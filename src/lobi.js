import { bukaPilihan } from './ringan.js';
import * as THREE from 'three';

/* Lobi: layar pembuka. Latarnya kota 3D yang digambar SEKALI lalu dibiarkan diam, jadi perangkat tidak bekerja selama di lobi.
   Digambar ulang hanya kalau tempat berangkat, sepeda, layar atau ukurannya berubah. */

const $ = id => document.getElementById(id);
// pose: letak pengendara x z arah, letak kamera, titik pandang, sudut pandang; start: titik berangkat di lajur kiri, searah jalan
const PLACES = [
  { id: 'alun', name: 'Alun-alun', pose: [-88.3, 9, .12, -83.9, 1, 9.6, -88.3, 1.28, 9.15, 50] },
  { id: 'tugu', name: 'Tugu 0 km', pose: [273, 139.5, Math.PI, 268.8, 1, 138.15, 273, 1.18, 138.75, 46], start: [246, 137.1, -.16] },
  { id: 'merlion', name: 'Merlion', pose: [437.5, -440.6, .1, 442, .9, -440, 437.5, 1.46, -440.6, 53], start: [398, -462.6, -.183] },
  { id: 'bantaran', name: 'Bantaran', pose: [-187, -595, 0, -182.8, 1, -593.65, -187, 1.18, -594.25, 46], start: [-284, -595, 0] },
];
const SIDE = [275, 139, Math.PI, 274.4, .8, 142.1, 275, .72, 139, 42];     // garasi: sepeda dari samping
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const IC = {
  bike: '<circle cx="5.500" cy="16.500" r="3.500"/><circle cx="18.500" cy="16.500" r="3.500"/><path d="M5.500 16.500l4-7h6l3 7M9.500 9.500l3 7h-7M15.500 9.500l-3 7M14.500 6h2l-1 3.500M8 7.500h3"/>',
  flag: '<path d="M5 21V4h13l-3 4 3 4H5"/>', ppl: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6M16 5.500a3 3 0 0 1 0 5.500M18 14.500c2 .8 3 2.700 3 5.500"/>',
  map: '<path d="M12 21s7-6.500 7-11.500A7 7 0 0 0 5 9.500C5 14.500 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>', gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20.500c.5-4 3.500-6 7.500-6s7 2 7.500 6"/>',
  on: '<path d="M4 10v4h4l5 4V6L8 10zM16.500 9a4 4 0 0 1 0 6"/>', off: '<path d="M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4"/>', go: '<path d="M5 12h14M13 6l6 6-6 6"/>', back: '<path d="M15 5l-7 7 7 7"/>',
};
const TITLE = { balap: 'Balapan', bareng: 'Main bareng', garasi: 'Pilih sepeda', nama: 'Nama pemain', atur: 'Pengaturan' };

export class Lobby {
  // g: jembatan ke main.js (lihat pemakaiannya di sana)
  constructor(g) {
    this.g = g; this.on = false; this.panel = null; this.dirty = false; this.cam = null; this.homes = new Map();
    let id = 'tugu'; try { id = localStorage.getItem('madiun_berangkat') || id; } catch (_) {}
    this.place = PLACES.find(p => p.id === id) || PLACES[1]; this.root = $('lobi');
    const el = this.el = (tag, cls, html, fn) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (tag === 'button') e.type = 'button'; if (fn) e.onclick = () => { e.blur(); fn(); }; return e; };
    const top = el('div', 'top'), logo = el('div', 'logo', '<h1>Sepeda Madiun</h1><div class="kerb"></div>');
    this.back = el('button', 'back', svg(IC.back) + '<span></span>', () => this.show(null));
    this.snd = el('button', 'ic', '', () => { g.sound(); this.fill(); }); this.rec = el('span', 'ic rec');
    const set = el('button', 'ic', svg(IC.gear), () => this.show('atur')); set.setAttribute('aria-label', 'Pengaturan');
    this.nm = el('button', 'ic nm', svg(IC.me) + '<span></span>', () => this.show('nama')); const ics = el('div', 'ics'); ics.append(this.rec, this.nm, this.snd, set); top.append(logo, this.back, ics);
    const menu = el('div', 'menu');
    for (const [ic, t, sub, fn, tag] of [[IC.bike, 'Gowes bebas', 'Keliling kota bersama rombongan', () => this.start()], [IC.flag, 'Balapan', '3 rute, bisa pilih putaran', () => this.show('balap')], [IC.ppl, 'Main bareng', 'Sampai 8 orang, pakai kode', () => this.show('bareng')], [IC.map, 'Misi', 'Jelajah landmark', () => g.toast('Misi belum ada. Tunggu versi berikutnya, ya.', 2500), 'Segera']])
      menu.append(el('button', 'm' + (menu.children.length ? '' : ' on'), `${svg(ic)}<span><b>${t}</b><i>${sub}</i></span>${tag ? `<em>${tag}</em>` : ''}`, fn));
    const from = el('div', 'from', '<div class="lab">Berangkat dari</div>'); this.chips = el('div', 'chips'); this.chips.setAttribute('role', 'group'); this.chips.setAttribute('aria-label', 'Berangkat dari');
    for (const p of PLACES) this.chips.append(el('button', '', p.name, () => { this.place = p; try { localStorage.setItem('madiun_berangkat', p.id); } catch (_) {} this.fill(); this.dirty = true; }));
    from.append(this.chips);
    const end = el('div', 'end'); this.me = el('button', 'me', `<u>${svg(IC.bike)}<s></s></u><span><b>Pilih sepeda</b><i></i></span>`, () => this.show('garasi'));
    end.append(this.me, el('button', 'go', 'Mulai gowes' + svg(IC.go), () => this.start()));
    this.pan = el('div', 'pan'); this.root.append(top, menu, from, end, this.pan);
    addEventListener('keydown', e => { if (!this.on) return; if (e.key === 'Escape' && this.panel) this.show(null); else if (e.key === 'Enter' && !this.panel && !/BUTTON|INPUT/.test(e.target.tagName)) this.start(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.dirty = true; });
    // suara menyala sejak awal, kecuali pemain pernah mematikannya. Browser biasanya menahan bunyinya sampai layar disentuh:
    // sentuhan pertama hanya melepas tahanan itu, jadi menekan tombol suara saat itu tidak malah mematikannya
    let off = false; try { off = localStorage.getItem('madiun_suara') === '0'; } catch (_) {}
    if (!off && new URLSearchParams(location.search).get('lobi') !== '0') {
      if (!g.audio.on) g.sound(); const kinds = ['click', 'keydown'];
      const wake = e => { for (const k of kinds) removeEventListener(k, wake, true); const c = g.audio.ctx; if (!c || !g.audio.on || c.state === 'running') return; c.resume(); if (this.on && (this.snd.contains(e.target) || e.key === 'm' || e.key === 'M')) e.stopImmediatePropagation(); };
      for (const k of kinds) addEventListener(k, wake, true);
    }
  }

  open(panel = null) { this.on = true; this.g.music.play(); document.body.classList.add('lobi'); document.body.classList.remove('menu'); this.show(panel || (this.asked ? null : 'nama')); this.shot(); }
  close() {
    if (!this.on) return; this.g.music.stop(); this.lend(); this.on = false; this.panel = null; this.cam = null; document.body.classList.remove('lobi', 'lobi-pan');
    this.g.camera.clearViewOffset(); this.g.sharp(false);
  }
  // berangkat; tamu di ruang orang lain muncul di dekat tuan ruang
  start() {
    this.close(); const room = this.g.room(), all = room.guest ? room.bikes.filter(r => !r.bot) : [], q = (all.find(r => r.id === 'p0') || all[0])?.ride;
    if (q) this.g.goTo(q.x, q.z, q.h, Math.max(1, +room.net.id.slice(1) || 1)); else if (!room.guest) this.g.go(this.place.start); this.g.begin();
  }

  // nama ditanyakan sekali, saat pertama kali main; sesudah itu diganti lewat tombol nama di kanan atas
  get asked() { try { return localStorage.getItem('madiun_nama') !== null; } catch (_) { return true; } }

  // meminjam panel yang sudah ada di permainan, lalu mengembalikannya ke tempat semula
  borrow(id) { const e = $(id); if (!this.homes.has(e)) { const m = document.createComment(id); e.before(m); this.homes.set(e, m); } this.pan.append(e); }
  lend() { for (const [e, m] of this.homes) m.replaceWith(e); this.homes.clear(); }

  show(kind) { const cut = (this.panel === 'garasi') !== (kind === 'garasi') || !this.panel !== !kind; if (this.panel === 'nama' && kind !== 'nama' && !this.asked) this.g.room().setName(''); this.draft = null; this.lend(); this.panel = kind; document.body.classList.toggle('lobi-pan', !!kind); this.fill(); this.pan.scrollTop = 0; if (cut) this.dirty = true; }
  fill() {
    const { g, el, pan } = this, on = g.audio.on, best = g.style.best.combo, who = g.rider();
    this.snd.innerHTML = svg(on ? IC.on : IC.off); this.snd.setAttribute('aria-label', on ? 'Matikan suara' : 'Nyalakan suara');
    this.rec.textContent = 'Rekor gaya ' + Math.round(best).toLocaleString('id-ID'); this.rec.hidden = !best;
    [...this.chips.children].forEach((b, i) => { const k = PLACES[i] === this.place; b.classList.toggle('on', k); b.setAttribute('aria-pressed', k); });
    this.me.querySelector('i').textContent = who.name + ' · Troy 16+'; this.me.querySelector('s').style.background = who.cfg?.mats?.MAT_Frame_Main?.[0] || '#999';
    this.nm.lastChild.textContent = g.room().me().n; this.nm.setAttribute('aria-label', 'Nama pemain: ' + g.room().me().n + '. Ganti nama');
    this.back.lastChild.textContent = TITLE[this.panel] || ''; this.back.setAttribute('aria-label', 'Kembali ke lobi');
    if (!this.panel) return;
    this.lend(); pan.replaceChildren(); const big = (t, fn) => pan.append(el('div', 'sp'), el('button', 'big', t, fn)), lab = t => pan.append(el('div', 'lab', t));
    if (this.panel === 'nama') {
      const n = el('input', 'name'), save = () => { g.room().setName(n.value); this.show(null); }; lab('Siapa yang main?');
      Object.assign(n, { maxLength: 14, placeholder: 'Nama panggilan', autocomplete: 'off', enterKeyHint: 'done', value: this.draft ?? g.room().name }); n.setAttribute('aria-label', 'Nama panggilan');
      n.oninput = () => { this.draft = n.value; }; n.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { n.blur(); save(); } };
      pan.append(n, el('p', 'mut', 'Muncul di atas kepalamu, di papan balapan, dan terlihat oleh teman saat main bareng. Boleh dikosongkan.')); big(this.asked ? 'Simpan' : 'Lanjut', save);
      if (matchMedia('(pointer:fine)').matches) n.focus();
    } else if (this.panel === 'balap') {
      if (g.room().guest) { pan.append(el('p', '', 'Balapan di ruang ini dimulai oleh tuan ruang. Kamu otomatis ikut begitu balapan dimulai.')); big('Mulai gowes', () => this.start()); return; }
      pan.append(...g.race.form(() => this.fill())); big('Mulai balapan', () => { this.close(); g.begin(); g.race.start(); });
    } else if (this.panel === 'bareng') { this.borrow('roomBox'); big('Mulai gowes', () => this.start()); }
    else if (this.panel === 'garasi') {
      lab('Pengendara dan sepeda'); const seg = el('div', 'who5');
      g.riders().forEach((r, i) => { const b = el('button', r === who ? 'on' : '', '<s></s>', () => { if (r !== g.rider()) { g.pick(i); this.fill(); this.dirty = true; } }); b.firstChild.style.background = r.cfg?.mats?.MAT_Frame_Main?.[0] || '#999'; b.append(r.name); b.setAttribute('aria-pressed', r === who); seg.append(b); });
      pan.append(seg); if (!g.room().guest) this.borrow('groupBox'); big('Pakai sepeda ini', () => this.show(null));
    } else {
      for (const id of ['bCar', 'bEco', 'grafis', 'bSteer', 'bGear', 'bFull']) {
        const src = $(id);
        if (id === 'grafis') {                                              // HP: daftar pilihan, sama dengan yang di menu
          if ($('rGrafis').hidden) continue;
          const l = el('label', 'opt', '<span>Grafis</span>'), s = src.cloneNode(true); s.removeAttribute('id'); s.value = src.value;
          s.onchange = () => { src.value = s.value; src.onchange(); s.blur(); }; l.onclick = bukaPilihan; l.append(s); pan.append(l); continue;
        }
        if (src.style.display === 'none') continue; pan.append(el('button', 'opt', src.textContent, () => { src.click(); this.fill(); }));
      }
      big('Selesai', () => this.show(null));
    }
  }

  // dipanggil tiap frame selama di lobi
  tick(dt) {
    const g = this.g; if (g.race.on) { this.close(); g.begin(); return; }     // tuan ruang memulai balapan
    if (g.room().net.on) { this.cam = null; g.step(dt); }                    // di dalam ruang: tetap terlihat oleh pemain lain
    if (this.dirty) this.shot();
  }

  // satu gambar latar: pengendara ditaruh di pose tempat yang dipilih, teman dan kendaraan disembunyikan sebentar
  shot() {
    this.dirty = false; const g = this.g, r = g.ride(), c = g.camera, W = innerWidth, H = innerHeight, tall = W < H, pan = !!this.panel;
    const [x, z, h, cx, cy, cz, tx, ty, tz, fov] = this.panel === 'garasi' ? SIDE : this.place.pose, keep = { x: r.x, z: r.z, h: r.h, v: r.v, walk: r.walk, off: r.off };
    g.sharp(true); this.cam = { pos: [cx, cy, cz], look: [tx, ty, tz], fov: tall ? Math.min(75, fov * 1.45) : fov };
    Object.assign(r, { walk: false, off: false }); r.land(); r.fall = null; r.falling = false; c.clearViewOffset();
    for (let i = 0; i < 24; i++) { Object.assign(r, { x, z, h, v: 0, steer: 0, leanA: 0 }); g.step(.05); }
    // pengendara digeser ke bagian layar yang tidak tertutup menu
    const p = new THREE.Vector3(x, 1, z).project(c), box = this.pan.getBoundingClientRect(), sx = tall ? .5 : pan ? box.left / W / 2 : this.panel ? .5 : .64, sy = tall ? .3 : null;
    c.setViewOffset(W, H, ((p.x + 1) / 2 - sx) * W, sy === null ? (H <= 720 ? .045 * H : 0) : ((1 - p.y) / 2 - sy) * H, W, H); c.updateMatrixWorld();
    const hid = [], hide = o => { if (o.visible) { o.visible = false; hid.push(o); } };
    g.scene.traverse(o => { if (o.isSprite) hide(o); }); hide(g.cars.group); for (const b of [...g.buddies(), ...g.room().bikes]) hide(b.bike.root);
    if (g.people.list.some(q => q.on && Math.hypot(q.wx - (x + cx) / 2, q.wz - (z + cz) / 2) < 3.2)) hide(g.people.group);          // pejalan kaki yang menghalangi
    g.draw(); for (const o of hid) o.visible = true; if (g.room().inside) Object.assign(r, keep);
  }
}
