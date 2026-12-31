import { Buddy } from './group.js';
import { Net, cleanCode, cleanName } from './net.js';

/* Main bareng: pemain lain (dan teman otomatis milik tuan ruang) ditampilkan dari keadaan yang dikirim lewat net.js. */

const DELAY = 130;                       // ms; ditampilkan sedikit terlambat supaya gerakannya mulus, bertambah sendiri bila sambungan tersendat
const r3 = v => Math.round(v * 1000) / 1000;
// urutan: x z h v steer lean crankW y pitch wp gy rush wob stand tanda f a c hFall
export function pack(o, pedal) {
  const F = o.fall;
  return [o.x, o.z, o.h, o.v, o.steer, o.leanA, o.crankW, o.y, o.pitch, o.wp, o.gy || 0, o.rush, o.wob || 0, o.stand,
    (o.walk ? 1 : 0) | (F ? 2 : 0) | (pedal ? 4 : 0) | (F && F.t > .5 ? 8 : 0), F ? F.f : 0, F ? F.a : 0, F ? F.c : 0, F ? F.h : 0].map(r3);
}
const KEYS = ['x', 'z', 'h', 'v', 'steer', 'leanA', 'crankW', 'y', 'pitch', 'wp', 'gy', 'rush', 'wob', 'stand'];

export class Remote extends Buddy {
  constructor(id, person, bikeAssets, riderAssets, scene) { super(person, bikeAssets, riderAssets, scene); this.id = id; this.q = []; this.off = null; this.lag = DELAY; this.ride.inv = 1; this.live(false); }
  live(on) { this.ready = on; this.bike.root.visible = this.label.visible = on; }
  push(T, s) {
    const now = performance.now(), d = now - T, q = this.q, l = q[q.length - 1]; if (l && T <= l.T) return;
    this.off = this.off === null || Math.abs(d - this.off) > 4000 ? d : Math.min(d, this.off + .4); if (l) { const need = Math.min(700, (T - l.T) + Math.max(0, d - this.off) + 40); this.lag = Math.max(DELAY, need > this.lag ? this.lag + (need - this.lag) * .35 : this.lag + (need - this.lag) * .02); }       // selisih jam kedua perangkat + jeda tercepat
    q.push({ T, s }); if (q.length > 30) q.shift(); this.seen = now;
  }
  follow(dt, t) {
    const q = this.q, r = this.ride; if (!q.length) return; const T = performance.now() - this.off - this.lag;
    while (q.length > 2 && q[1].T <= T) q.shift();
    const a = q[0], b = q[1] || a, k = b.T > a.T ? Math.max(0, Math.min(1, (T - a.T) / (b.T - a.T))) : 1, far = Math.hypot(b.s[0] - a.s[0], b.s[1] - a.s[1]) > 12;
    KEYS.forEach((n, i) => { let d = b.s[i] - a.s[i]; if (n === 'h') d = Math.atan2(Math.sin(d), Math.cos(d)); r[n] = far ? b.s[i] : a.s[i] + d * k; });
    const late = Math.max(0, Math.min(250, T - b.T)) / 1000; if (late && k >= 1) { r.x += Math.cos(r.h) * r.v * late; r.z -= Math.sin(r.h) * r.v * late; }   // data terlambat: lanjutkan sebentar
    const s = k < .5 ? a.s : b.s, fl = s[14] | 0, was = r.falling;
    r.walk = !!(fl & 1); r.falling = !!(fl & 2); this.pedal = !!(fl & 4); if (r.falling && !was) r.falls = (r.falls || 0) + 1;
    r.fall = r.falling ? { t: fl & 8 ? 1 : .1, f: s[15], a: s[16], c: s[17], h: s[18] } : null; r.inv = 1; r.wt2 = t;
    r.stepRush(dt, r.rush); if (!this.ready) this.live(true);
    this.sync(dt, r.v / this.bike.wheelR);
  }
}

export class Room {
  // g: jembatan ke main.js (lihat pemakaiannya di sana)
  constructor(g) {
    this.g = g; this.remotes = new Map(); this.human = new Set(); this.state = 'luar'; this.msg = '';
    this.net = new Net({
      status: s => { this.msg = s; this.draw(); }, list: l => this.setList(l), clock: c => g.clock(c), cars: (T, a) => g.cars.take(T, a),
      world: (id, T, s) => { const r = this.remotes.get(id); if (r) { r.push(T, s); if (this.greet && !r.bot && id === 'p0') { this.greet = false; g.goTo(s[0], s[1], s[2], Math.max(1, +this.net.id.slice(1) || 1)); } } },
      bell: id => { const r = this.remotes.get(id); if (r && r.ready) g.ring(r); },
      race: (m, id) => g.race.hear(m, id),
      lost: () => { this.clear(); this.state = 'sambung'; this.msg = 'Sambungan putus, menyambung lagi…'; g.toast(this.msg); this.changed(); },
      back: () => { this.state = 'dalam'; this.changed(); g.toast(this.net.host ? 'Tersambung lagi. Kamu sekarang tuan ruang.' : 'Tersambung lagi.'); },
      gone: e => { this.state = 'luar'; this.msg = 'Keluar dari ruang: ' + e; g.toast(this.msg); this.changed(); },
    });
    this.box = document.getElementById('roomBox'); this.name = localStorage.getItem('madiun_nama') || '';
    addEventListener('pagehide', () => this.net.close());
  }
  get inside() { return this.state === 'dalam'; }
  get guest() { return this.inside && !this.net.host; }
  get players() { return this.net.list.filter(q => !q.b); }
  get bikes() { return [...this.remotes.values()].filter(r => r.ready); }
  me() { return { n: cleanName(this.name.trim() || this.g.riderName()), r: this.g.riderIndex() }; }
  // nama pemain, diisi di lobi atau di panel ini; kosong = nama pemilik sepedanya
  setName(v) { this.name = v.trim() && cleanName(v); try { localStorage.setItem('madiun_nama', this.name); } catch (_) {} this.g.named(); this.hello(); this.draw(); }
  hello() { this.net.hello(this.me(), this.net.host || !this.net.on ? this.g.bots() : []); }

  async go(code) {
    if (this.state === 'sambung') return;
    this.state = 'sambung'; this.msg = 'Menyambung…'; this.greet = !!code; this.net.me = this.me(); this.net.bots = []; this.draw();
    try {
      if (code) await this.net.enter(code); else await this.net.create();
      if (!this.net.on) return; this.state = 'dalam'; this.msg = ''; if (this.net.host) this.greet = false;
      this.changed(); this.g.toast(this.net.host ? (code ? 'Belum ada orang di ruang ini. Kamu yang pertama.' : 'Ruang dibuat. Bagikan kodenya: ') + (code ? '' : this.net.code) : 'Masuk ruang ' + this.net.code, 4000);
    } catch (e) { this.state = 'luar'; this.msg = 'Gagal: ' + e.message + '. Coba lagi.'; this.changed(); }
  }
  leave() { this.net.close(); this.clear(); this.state = 'luar'; this.msg = ''; this.changed(); }
  changed() { this.g.race.stop(); this.setList(this.net.list); this.g.regroup(); this.hello(); this.draw(); }
  clear() { for (const r of this.remotes.values()) r.dispose(this.g.scene); this.remotes.clear(); }

  setList(l) {
    const seen = new Set(), names = new Set();
    for (const q of this.net.on ? l : []) {
      const p = this.g.riders[q.r | 0] || this.g.riders[0]; if (!q.b) names.add(p.name); if (q.id === this.net.id || (this.net.host && q.b)) continue;
      const key = q.r + '|' + q.n; seen.add(q.id); let r = this.remotes.get(q.id);
      if (r && r.key !== key) { r.dispose(this.g.scene); this.remotes.delete(q.id); r = null; }
      if (!r) { r = this.g.make(q.id, { ...p, name: cleanName(q.n) }, !!q.b); r.key = key; r.bot = !!q.b; this.remotes.set(q.id, r); }
    }
    for (const [id, r] of this.remotes) if (!seen.has(id)) { r.dispose(this.g.scene); this.remotes.delete(id); }
    // teman otomatis yang sepedanya dipakai pemain sungguhan tidak ikut
    const was = [...this.human].sort().join(); this.human = names;
    if (this.inside && this.net.host && was !== [...names].sort().join()) { this.g.regroup(); this.net.bots = this.g.bots(); this.net.roster(); }
    this.draw();
  }

  step(dt, t, ride, clock) {
    if (!this.net.on) return;
    for (const r of this.remotes.values()) r.follow(dt, t);
    this.net.send(() => ({ me: pack(ride, ride.pedalling), clock, bots: this.net.host ? this.g.buddies().map(b => [b.name, pack(b.ride, b.pedal)]) : [], cars: () => this.g.cars.pack() }));
    // bersenggolan: tiap perangkat hanya menggeser atau menjatuhkan pemainnya sendiri
    for (const { ride: o, id } of this.bikes) {
      if (this.g.race.done(id)) continue;                              // sudah finis dan mungkin berhenti di garis: jangan sampai ditabrak
      const dx = ride.x - o.x, dz = ride.z - o.z, d = Math.hypot(dx, dz); if (d >= .95 || d < 1e-6 || Math.abs(ride.y - o.y) > .2) continue;
      const ux = dx / d, uz = dz / d, mine = -(Math.cos(ride.h) * ux - Math.sin(ride.h) * uz) * ride.v, his = (Math.cos(o.h) * ux - Math.sin(o.h) * uz) * o.v;
      ride.x += ux * (.95 - d) * .5; ride.z += uz * (.95 - d) * .5;
      if (mine > his && mine + his > (o.falling ? 2.4 : 3.4)) ride.crash(ride.v * .3);
    }
    if ((this.tick = (this.tick || 0) - dt) <= 0) { this.tick = .5; for (const [id, el] of this.dist || []) { const r = this.remotes.get(id); if (r) el.textContent = r.ready ? Math.round(Math.hypot(r.ride.x - ride.x, r.ride.z - ride.z)) + ' m' : '…'; } }
  }

  /* ---------- panel ---------- */
  link() { const u = new URL(location.href); u.search = ''; u.hash = ''; u.searchParams.set('ruang', this.net.code); return u.href; }
  async share() {
    const url = this.link();
    try { if (this.g.hp && navigator.share) { await navigator.share({ title: 'Sepeda Madiun', text: 'Ayo sepedaan bareng! Kode ruang: ' + this.net.code, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); this.g.toast('Tautan disalin. Kirim ke temanmu.'); } catch (_) { this.g.toast('Kirim tautan ini: ' + url, 9000); }
  }
  draw() {
    const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
    const btn = (txt, fn, cls) => { const b = el('button', txt, cls); b.onclick = () => { b.blur(); fn(); }; return b; };
    const B = this.box, focus = document.activeElement?.id; document.getElementById('bRoom').textContent = this.inside ? `Ruang ${this.net.code} · ${this.players.length} orang` : 'Main bareng';
    if (this.state === 'luar' && B.contains(document.activeElement) && focus && B.dataset.s === 'luar' && !this.msg) return;     // sedang mengetik
    B.dataset.s = this.state; B.replaceChildren(el('div', 'Main bareng', 'gt')); this.dist = [];
    if (this.state === 'sambung') { B.append(el('div', this.msg, 'mut'), btn('Batal', () => this.leave())); return; }
    if (!this.inside) {
      const n = el('input'); n.id = 'inName'; n.maxLength = 14; n.placeholder = 'Nama kamu'; n.value = this.name || this.g.riderName(); n.autocomplete = 'off'; n.setAttribute('aria-label', 'Nama kamu');
      n.oninput = () => { this.name = n.value; try { localStorage.setItem('madiun_nama', n.value); } catch (_) {} this.g.named(); };
      const c = el('input'); c.id = 'inCode'; c.maxLength = 5; c.placeholder = 'Kode'; c.value = this.want || ''; c.autocomplete = 'off'; c.autocapitalize = 'characters'; c.setAttribute('aria-label', 'Kode ruang'); c.oninput = () => { c.value = cleanCode(c.value); this.want = c.value; };
      const join = () => { if (cleanCode(c.value).length < 5) { this.g.toast('Kode ruang 5 huruf/angka.'); c.focus(); return; } this.go(cleanCode(c.value)); };
      c.onkeydown = e => { if (e.key === 'Enter') join(); };
      const row = el('div', null, 'row'); row.append(c, btn('Gabung', join, this.want ? 'on' : ''));
      B.append(n, row, btn('Buat ruang baru', () => this.go(null), this.want ? '' : 'on')); if (this.msg) B.append(el('div', this.msg, 'mut')); return;
    }
    const top = el('div', null, 'row'); top.append(el('b', this.net.code, 'code'), btn('Bagikan', () => this.share(), 'on')); B.append(top);
    for (const q of this.players) {
      const row = el('div', null, 'row'), me = q.id === this.net.id; row.append(el('span', q.n + (me ? ' (kamu)' : ''), 'who'));
      if (!me) { const d = el('span', '…', 'mut'); this.dist.push([q.id, d]); row.append(d, btn('Susul', () => { const r = this.remotes.get(q.id); if (r?.ready) this.g.goTo(r.ride.x, r.ride.z, r.ride.h, 1); })); }
      B.append(row);
    }
    if (this.players.length < 2) B.append(el('div', 'Menunggu teman masuk…', 'mut'));
    if (this.net.via === 'relay') B.append(el('div', 'Lewat penerus: gerakan teman sedikit terlambat.', 'mut'));
    B.append(btn('Keluar ruang', () => this.leave()));
  }
}
