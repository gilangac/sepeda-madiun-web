import { Line, BROKERS, token } from './relay.js';

/* Sambungan main bareng: WebRTC antar-peramban lewat PeerJS (server perantara publik hanya untuk mempertemukan).
   Kalau jaringan memblokir sambungan langsung (sering di data seluler), otomatis lewat penerus (relay.js).
   Bentuk bintang: satu orang menjadi tuan ruang dan meneruskan keadaan semua orang. Kalau ia keluar, yang tersisa
   pindah ke alamat cadangan (era berikutnya dari kode yang sama) dan yang pertama tiba menjadi tuan ruang baru;
   ia lalu mengambil alamat aslinya begitu bebas, supaya kode yang sudah dibagikan tetap berlaku. */

const PRE = 'sepeda-madiun-v1-', MAX = 8, RATE = 80, RATE_R = 140, ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(5))].map(b => ABC[b % ABC.length]).join('');
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14) || 'Pemain';
// server TURN bawaan PeerJS sudah mati, jadi hanya STUN; cadangannya relay.js
const ICE = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const okState = s => Array.isArray(s) && s.length >= 19 && s.length < 40 && s.every(Number.isFinite);

let lib = null;
const loadPeer = () => lib = lib || new Promise((ok, no) => {
  if (window.Peer) return ok(window.Peer);
  const s = document.createElement('script'); s.src = new URL('./peerjs.min.js', import.meta.url); s.onload = () => ok(window.Peer); s.onerror = () => { lib = null; no(new Error('pustaka gagal dimuat')); }; document.head.append(s);
});

export class Net {
  // cb: status(teks), list(daftar), world(id, waktu, keadaan), clock(detik), bell(id), lost(), full()
  constructor(cb) { this.cb = cb; this.gen = 0; this.reset(); }
  reset() { this.code = null; this.host = this.on = false; this.id = null; this.peer = this.up = null; this.conns = new Map(); this.list = []; this.n = 0; this.sent = 0; this.era = 0; this.base = null; this.via = ''; this.lines = []; this.rconn = new Map(); this.me0 = token(); this.sentR = 0; }
  addr(e) { return PRE + this.code + (e ? '-' + e : ''); }

  async create() { const code = newCode(); await this.enter(code, true); return code; }

  // masuk ruang: kalau belum ada tuan ruang, jadilah tuan ruangnya
  async enter(code, fresh = false, tries = 4, era = 0, lead = false, hold = 0) {      // lead: langsung buka ruang; hold: ms menunggu orang lain membukanya dulu
    this.close(); const g = ++this.gen; this.code = code; this.era = era;
    let Peer; try { Peer = await loadPeer(); } catch (e) { if (g === this.gen) { this.close(); throw e; } return; }
    let why = 'tidak ada jawaban';
    const t0 = performance.now();
    for (let i = 0; i < tries && g === this.gen; i++) {
      if (!fresh && !(lead && i === 0)) {
        const r = await this.join(Peer, g); if (g !== this.gen || r === 'ok') return;
        why = r; if (r === 'penuh') break;
        if (r === 'sepi') { this.cb.status('Ruangnya ada, tapi pembuatnya sedang tidak membuka game. Menunggu…'); this.asleep = true; i--; continue; }
        if (r !== 'kosong' || performance.now() - t0 < hold) { await wait(500); continue; }
      }
      const r = await this.serve(Peer, g); if (g !== this.gen || r === 'ok') return;
      why = r; if (fresh && r === 'terpakai') { this.code = newCode(); continue; }
      await wait(1000);
    }
    if (g !== this.gen) return;
    this.close(); throw new Error(why);
  }

  open(p) { return new Promise(ok => { const t = setTimeout(() => ok('mati'), 9000); p.on('open', () => { clearTimeout(t); ok('ok'); }); p.on('error', e => { clearTimeout(t); ok(e.type === 'unavailable-id' ? 'terpakai' : 'mati'); }); }); }

  // cari tuan ruang lewat dua jalur sekaligus; sambungan langsung diutamakan, penerus dipakai bila yang langsung tidak jadi
  async join(Peer, g) {
    if (!this.asleep) this.cb.status('Mencari ruang…');
    const t0 = performance.now(), me = token(), hi = () => ({ t: 'hi', ...this.me }); let rtc = '?', pick = null, pong = null, res = null, tp = 0, lineAt = 0, lastPing = 0;
    const p = new Peer(ICE); this.peer = p; let c = null;
    const data = (m, up) => {
      if (g !== this.gen || !m || res && res !== 'ok') return; this.heard = performance.now();
      if (m.t === 'ok' && !this.on) { this.up = up; this.via = pick; this.id = m.id; this.era = Math.max(0, m.e | 0); this.host = false; this.on = true; res = 'ok'; this.beat(g); }
      else if (m.t === 'full') res = 'penuh';
      else if (!this.on) return;
      else if (m.t === 'gone') this.lost(g, this.era);
      else if (m.t === 'list' && Array.isArray(m.l)) { this.list = m.l.slice(0, 20); this.cb.list(this.list); }
      else if (m.t === 'w' && m.p) { if (Number.isFinite(m.c)) this.cb.clock(m.c); for (const k in m.p) if (k !== this.id && Array.isArray(m.p[k]) && okState(m.p[k][1])) this.cb.world(k, +m.p[k][0] || 0, m.p[k][1]); if (Array.isArray(m.v)) this.cb.cars?.(+m.vT || 0, m.v); }
      else if (m.t === 'bell' && m.id !== this.id) this.cb.bell(m.id);
      else if (m.t === 'race') this.cb.race?.(m.m, null);
    };
    let missAt = 0;
    p.on('error', e => { if (pick) return; if (e.type === 'peer-unavailable') { rtc = 'kosong'; missAt = performance.now(); } else rtc = 'mati'; });
    const dial = () => {
      c = p.connect(this.addr(this.era), { serialization: 'json' }); if (!c) { rtc = 'mati'; return; }
      const k = c; k.on('open', () => { if (k === c) rtc = 'buka'; }); k.on('data', m => { if (pick === 'rtc' && k === c) data(m, k); });
      k.on('close', () => { if (this.up === k && this.on) this.lost(g); });
    };
    p.on('open', dial);
    const lines = this.lines = BROKERS.map(u => new Line(u, this.code, ['/g/' + me, '/a'], (topic, m, line) => {
      if (m.t === 'pong') { if (!pong) pong = { line, h: m.h, at: performance.now() }; }
      else if (pick === 'relay' && line === pong.line && m.h === pong.h) data(m, up);
    }));
    const up = { get open() { return pong.line.ok; }, send: m => pong.line.pub('/h', { g: me, ...m }), close: () => pong.line.pub('/h', { g: me, t: 'bye' }) };
    const clean = r => { p.destroy(); lines.forEach(l => l.close()); return r; };
    for (;;) {
      await wait(100); const now = performance.now(), T = now - t0;
      if (g !== this.gen) { clean(); return; }
      if (res === 'ok') { if (pick === 'rtc') { lines.forEach(l => l.close()); this.lines = []; } else { p.destroy(); lines.forEach(l => l !== pong.line && l.close()); this.lines = [pong.line]; } return 'ok'; }
      if (res) return clean(res);
      if (rtc === '?' && T > 12000) rtc = p.open ? 'macet' : 'mati';
      if (!lineAt && lines.some(l => l.ok)) lineAt = now;
      if (pick) { if (pick === 'relay' && now - lastPing > 1500) { lastPing = now; up.send(hi()); } if (now - tp > 9000) return clean('sambungan gagal'); continue; }
      if (rtc === 'buka') { pick = 'rtc'; tp = now; c.send(hi()); continue; }
      if (rtc === 'kosong' && missAt && now - missAt > 1200 && p.open) { missAt = 0; dial(); }                // tuan ruang mungkin baru saja muncul
      if (pong && (rtc === 'mati' || rtc === 'macet' || now - pong.at > 4500)) { pick = 'relay'; tp = now; lastPing = 0; continue; }
      if (!pong && now - lastPing > 900) { lastPing = now; lines.forEach(l => l.pub('/h', { g: me, t: 'ping', e: this.era })); }
      if (pong || rtc === '?') continue;
      const quiet = lineAt && now - lineAt > 3500;                                          // penerus terhubung tetapi tidak ada tuan ruang yang menjawab
      if (rtc === 'kosong' && (quiet || T > 8000)) return clean('kosong');
      if (rtc === 'macet' && (quiet || T > 14000)) return clean('sepi');
      if (rtc === 'mati') { if (quiet) return clean('kosong'); if (T > 14000) return clean('tidak ada sambungan internet'); }
    }
  }

  async serve(Peer, g) {
    this.cb.status('Membuka ruang…');
    const p = new Peer(this.addr(this.era), ICE); this.peer = p;
    this.lines = BROKERS.map(u => new Line(u, this.code, ['/h', '/g/' + this.me0], (topic, m, line) => { if (g === this.gen) this.relayed(topic, m, line, g); }));
    const o = await this.open(p); if (g !== this.gen) { p.destroy(); return; }
    const fail = r => { p.destroy(); this.lines.forEach(l => l.close()); this.lines = []; return r; };
    if (o === 'terpakai') return fail(o);
    if (o !== 'ok') { p.destroy(); this.peer = null; if (!this.lines.some(l => l.ok)) await Promise.race([wait(5000), ...this.lines.map(l => l.ready)]); if (g !== this.gen) return; if (!this.lines.some(l => l.ok)) return fail('tidak ada sambungan internet'); }
    this.host = this.on = true; this.id = 'p0'; this.n = 0; this.latest = {};
    p.on('error', e => { if (g === this.gen && e.type === 'unavailable-id') this.lost(g, this.era); });       // kode sudah diambil alih orang lain saat kita terputus: gabung ke dia
    p.on('connection', c => this.accept(c, g));
    if (this.era || !this.peer) this.claim(Peer, g);
    this.beat(g); this.roster(); return 'ok';
  }

  // pesan yang datang lewat penerus, di sisi tuan ruang
  relayed(topic, m, line, g) {
    const h = this.me0;
    if (topic !== '/h') { if (m.t === 'pong' && m.h !== h && this.on && !this.conns.size) this.lost(g, this.era); return; }        // ternyata sudah ada tuan ruang lain
    if (!this.on || m.g === h || typeof m.g !== 'string' || !/^[0-9a-f]{16}$/.test(m.g)) return;
    const back = d => line.pub('/g/' + m.g, { h, ...d });
    if (m.t === 'ping') { if (this.era >= (m.e | 0)) back({ t: 'pong' }); return; }
    let c = this.rconn.get(m.g);
    if (!c) {
      if (m.t !== 'hi') { if (m.t === 's') back({ t: 'gone' }); return; }
      const on = {}; c = { relay: line, get open() { return line.ok; }, send: back, on: (k, f) => { on[k] = f; }, emit: (k, v) => on[k]?.(v), close: () => { if (this.rconn.delete(m.g)) c.emit('close'); } };
      this.rconn.set(m.g, c); this.accept(c, g);
    }
    if (c.relay !== line) return;
    if (m.t === 'bye') c.close(); else c.emit('data', m);
  }

  // ambil alamat asli ruang; selama masih ditahan server perantara, coba lagi berkala
  async claim(Peer, g) {
    while (g === this.gen) {
      const p = new Peer(this.addr(0), ICE), o = await this.open(p); if (g !== this.gen) { p.destroy(); return; }
      if (o === 'ok') { this.base = p; p.on('connection', c => this.accept(c, g)); return; }
      p.destroy(); await wait(6000);
    }
  }

  accept(c, g) {
      let id = null;
      c.on('data', m => {
        if (g !== this.gen || !m) return;
        if (m.t === 'hi') {
          const info = { n: cleanName(m.n), r: Math.max(0, Math.min(99, m.r | 0)) };
          if (!id) { if (this.conns.size >= MAX - 1) { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); return; } id = 'p' + ++this.n; this.conns.set(id, { c, info, heard: performance.now() }); c.send({ t: 'ok', id, e: this.era }); }
          else if (this.conns.has(id)) { const u = this.conns.get(id); u.heard = performance.now(); if (c.relay) c.send({ t: 'ok', id, e: this.era }); if (u.info.n === info.n && u.info.r === info.r) { c.send({ t: 'list', l: this.list }); return; } u.info = info; }
          this.roster(); return;
        }
        const u = id && this.conns.get(id); if (!u) return; u.heard = performance.now();
        if (m.t === 's' && okState(m.s)) { this.latest[id] = [+m.T || 0, m.s]; this.cb.world(id, +m.T || 0, m.s); }
        else if (m.t === 'bell' && !(u.bell > performance.now())) { u.bell = performance.now() + 700; this.cb.bell(id); this.cast({ t: 'bell', id }, id); }
        else if (m.t === 'race') this.cb.race?.(m.m, id);
      });
      c.on('close', () => { if (g === this.gen) this.drop(id); });
  }

  drop(id) { const u = this.conns.get(id); if (!u) return; this.conns.delete(id); delete this.latest[id]; try { u.c.close(); } catch (_) {} this.roster(); }
  // lewat penerus cukup satu siaran per broker, bukan satu per orang
  cast(m, not) {
    const lines = new Set(); let slow = true; if (m.t === 'w') { const now = performance.now(); slow = now - this.sentR >= RATE_R; if (slow) this.sentR = now; }
    for (const [id, u] of this.conns) { if (u.c.relay) lines.add(u.c.relay); else if (id !== not && u.c.open) u.c.send(m); }
    // siaran penerus lebih jarang: data kendaraan dari kiriman yang dilewati dititipkan ke siaran berikutnya
    if (m.v) this.carV = { v: m.v, vT: m.vT };
    if (slow && lines.size) { for (const l of lines) l.pub('/a', { h: this.me0, ...m, ...(m.t === 'w' ? this.carV : null) }); if (m.t === 'w') this.carV = null; }
  }
  roster() {
    if (!this.host) return;
    this.list = [{ id: 'p0', ...this.me }, ...[...this.conns].map(([id, u]) => ({ id, ...u.info })), ...(this.bots || []).map(b => ({ id: 'b:' + b.n, n: b.n, r: b.r, b: 1 }))];
    this.cast({ t: 'list', l: this.list }); this.cb.list(this.list);
  }

  // nama atau sepeda berubah; bots = teman otomatis milik tuan ruang
  hello(me, bots) { this.me = me; if (bots) this.bots = bots; if (!this.on) return; if (this.host) this.roster(); else if (this.up?.open) this.up.send({ t: 'hi', ...me }); }

  // pesan balapan: tuan ruang ke semua orang, tamu ke tuan ruang
  race(m) { if (!this.on) return; if (this.host) this.cast({ t: 'race', m }); else if (this.up?.open) this.up.send({ t: 'race', m }); }

  send(get, force) {
    const now = performance.now(); if (!this.on || (!force && now - this.sent < (this.via === 'relay' ? RATE_R : RATE))) return; this.sent = now; this.get = get;
    const T = Math.round(now), d = get();
    if (this.host) {
      if (!this.conns.size) return;
      const p = { ...this.latest, p0: [T, d.me] }; for (const [k, s] of d.bots) p['b:' + k] = [T, s];
      const m = { t: 'w', c: d.clock, p };
      if (d.cars && now - (this.sentV || 0) >= 190) { m.v = d.cars(); m.vT = T; this.sentV = now; }      // kendaraan cukup ~5 kali per detik
      this.cast(m);
    } else if (this.up?.open) this.up.send({ t: 's', T, s: d.me });
  }
  bell() { if (!this.on) return; if (this.host) this.cast({ t: 'bell', id: 'p0' }); else if (this.up?.open) this.up.send({ t: 'bell' }); }

  // detak: tetap mengirim saat tab tersembunyi, dan mendeteksi yang hilang diam-diam
  beat(g) {
    clearInterval(this.timer); this.heard = performance.now(); let last = performance.now(), had = 0;
    this.timer = setInterval(() => {
      if (g !== this.gen) return; const now = performance.now(), last0 = last, slept = now - last > 5000, guests = had; last = now; had = this.conns.size;
      if (this.get && now - this.sent > 900) this.send(this.get, true);
      if (this.host) for (const q of [this.peer, this.base]) if (q && q.disconnected && !q.destroyed && !(q.tryT > now)) { q.tryT = now + 3000; try { q.reconnect(); } catch (_) {} }
      if (slept && !document.hidden) {                                                       // perangkat baru bangun atau kembali dari aplikasi lain
        this.lines.forEach(l => l.redial());
        if (this.host && guests && now - last0 > 8000) return this.lost(g);                  // yang lain sudah pindah, susul mereka
        if (this.host) this.probe = 4;
      }
      if (this.probe > 0 && this.lines.some(l => l.ok)) { this.probe--; this.lines.forEach(l => l.pub('/h', { g: this.me0, t: 'ping', e: 0 })); }
      if (slept) { this.heard = now; for (const u of this.conns.values()) u.heard = now; return; }     // beri kesempatan dulu
      if (this.host) { for (const [id, u] of this.conns) if (now - u.heard > 12000) this.drop(id); }
      else if (now - this.heard > 9000) this.lost(g);
    }, 1000);
  }

  // sambungan putus: masuk lagi dengan kode yang sama, bergiliran supaya tidak berebut jadi tuan ruang
  async lost(g, era = this.era + 1) {
    if (g !== this.gen) return;
    const code = this.code, moved = !this.host && era > this.era, rank = Math.max(0, this.list.filter(q => !q.b && q.id !== 'p0').findIndex(q => q.id === this.id));
    this.close(); const k = ++this.gen; this.code = code; this.cb.lost();
    // penerusnya = tamu yang paling dulu masuk; ia langsung membuka ruang, yang lain menyusul
    await wait(moved ? 300 + Math.min(rank, 2) * 900 : 400); if (k !== this.gen) return;
    try { await this.enter(code, false, 8, era, moved && rank === 0, moved ? rank * 9000 : 0); if (this.on) this.cb.back(); } catch (e) { this.cb.gone(e.message); }
  }

  close() { this.gen++; clearInterval(this.timer); this.asleep = false; try { this.up?.close(); this.peer?.destroy(); this.base?.destroy(); } catch (_) {} { const l = this.lines; setTimeout(() => l.forEach(q => q.close()), 300); } const me = this.me, bots = this.bots; this.reset(); this.me = me; this.bots = bots; }
}
