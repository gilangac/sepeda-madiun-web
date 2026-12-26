/* Sambungan main bareng: WebRTC antar-peramban lewat PeerJS (server perantara publik hanya untuk mempertemukan).
   Bentuk bintang: satu orang menjadi tuan ruang dan meneruskan keadaan semua orang. Kalau ia keluar, yang tersisa
   pindah ke alamat cadangan (era berikutnya dari kode yang sama) dan yang pertama tiba menjadi tuan ruang baru;
   ia lalu mengambil alamat aslinya begitu bebas, supaya kode yang sudah dibagikan tetap berlaku. */

const PRE = 'sepeda-madiun-v1-', MAX = 8, RATE = 80, ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(5))].map(b => ABC[b % ABC.length]).join('');
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const cleanName = s => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14) || 'Pemain';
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
  reset() { this.code = null; this.host = this.on = false; this.id = null; this.peer = this.up = null; this.conns = new Map(); this.list = []; this.n = 0; this.sent = 0; this.era = 0; this.base = null; }
  addr(e) { return PRE + this.code + (e ? '-' + e : ''); }

  async create() { const code = newCode(); await this.enter(code, true); return code; }

  // masuk ruang: kalau belum ada tuan ruang, jadilah tuan ruangnya
  async enter(code, fresh = false, tries = 4, era = 0) {
    this.close(); const g = ++this.gen; this.code = code; this.era = era;
    let Peer; try { Peer = await loadPeer(); } catch (e) { if (g === this.gen) { this.close(); throw e; } return; }
    let why = 'tidak ada jawaban';
    for (let i = 0; i < tries && g === this.gen; i++) {
      if (!fresh) {
        const r = await this.join(Peer, g); if (g !== this.gen) return; if (r === 'ok') return;
        why = r; if (r === 'penuh') break;
        if (r !== 'kosong') { await wait(1200); continue; }
      }
      const r = await this.serve(Peer, g); if (g !== this.gen) return; if (r === 'ok') return;
      why = r; if (fresh && r === 'terpakai') { this.code = newCode(); continue; }
      await wait(1000);
    }
    if (g !== this.gen) return;
    this.close(); throw new Error(why);
  }

  open(p) { return new Promise(ok => { const t = setTimeout(() => ok('server perantara tidak menjawab'), 12000); p.on('open', () => { clearTimeout(t); ok('ok'); }); p.on('error', e => { clearTimeout(t); ok(e.type === 'unavailable-id' ? 'terpakai' : 'tidak ada sambungan internet'); }); }); }

  async join(Peer, g) {
    this.cb.status('Mencari ruang…');
    const p = new Peer(); this.peer = p; const o = await this.open(p); if (g !== this.gen) { p.destroy(); return; } if (o !== 'ok') { p.destroy(); return o; }
    return new Promise(ok => {
      let done = false; const end = r => { if (done) return; done = true; clearTimeout(t); if (r !== 'ok') p.destroy(); ok(r); };
      const t = setTimeout(() => end('jaringan memblokir sambungan langsung'), 11000);
      p.on('error', e => end(e.type === 'peer-unavailable' ? 'kosong' : 'sambungan gagal'));
      const c = p.connect(this.addr(this.era), { serialization: 'json' });
      c.on('open', () => c.send({ t: 'hi', ...this.me }));
      c.on('data', m => {
        if (g !== this.gen || !m) return; this.heard = performance.now();
        if (m.t === 'ok') { this.up = c; this.id = m.id; this.era = Math.max(0, m.e | 0); this.host = false; this.on = true; this.beat(g); end('ok'); }
        else if (m.t === 'full') end('penuh');
        else if (m.t === 'list' && Array.isArray(m.l)) { this.list = m.l.slice(0, 20); this.cb.list(this.list); }
        else if (m.t === 'w' && m.p) { if (Number.isFinite(m.c)) this.cb.clock(m.c); for (const k in m.p) if (k !== this.id && Array.isArray(m.p[k]) && okState(m.p[k][1])) this.cb.world(k, +m.p[k][0] || 0, m.p[k][1]); }
        else if (m.t === 'bell') this.cb.bell(m.id);
      });
      c.on('close', () => { if (this.up === c) this.lost(g); else end('sambungan ditutup'); });
    });
  }

  async serve(Peer, g) {
    this.cb.status('Membuka ruang…');
    const p = new Peer(this.addr(this.era)); this.peer = p; const o = await this.open(p); if (g !== this.gen) { p.destroy(); return; } if (o !== 'ok') { p.destroy(); return o; }
    this.host = this.on = true; this.id = 'p0'; this.n = 0; this.latest = {};
    p.on('disconnected', () => { if (g === this.gen) setTimeout(() => { if (g === this.gen && !p.destroyed && p.disconnected) try { p.reconnect(); } catch (_) {} }, 1500); });
    p.on('error', e => { if (g === this.gen && e.type === 'unavailable-id') this.lost(g); });       // kode sudah diambil alih orang lain saat kita terputus
    p.on('connection', c => this.accept(c, g));
    if (this.era) this.claim(Peer, g);
    this.beat(g); this.roster(); return 'ok';
  }

  // ambil alamat asli ruang; selama masih ditahan server perantara, coba lagi berkala
  async claim(Peer, g) {
    while (g === this.gen) {
      const p = new Peer(this.addr(0)), o = await this.open(p); if (g !== this.gen) { p.destroy(); return; }
      if (o === 'ok') { this.base = p; p.on('connection', c => this.accept(c, g)); p.on('disconnected', () => { if (g === this.gen && !p.destroyed) setTimeout(() => { if (g === this.gen && p.disconnected && !p.destroyed) try { p.reconnect(); } catch (_) {} }, 1500); }); return; }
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
          else this.conns.get(id).info = info;
          this.roster(); return;
        }
        const u = id && this.conns.get(id); if (!u) return; u.heard = performance.now();
        if (m.t === 's' && okState(m.s)) { this.latest[id] = [+m.T || 0, m.s]; this.cb.world(id, +m.T || 0, m.s); }
        else if (m.t === 'bell' && !(u.bell > performance.now())) { u.bell = performance.now() + 700; this.cb.bell(id); this.cast({ t: 'bell', id }, id); }
      });
      c.on('close', () => { if (g === this.gen) this.drop(id); });
  }

  drop(id) { const u = this.conns.get(id); if (!u) return; this.conns.delete(id); delete this.latest[id]; try { u.c.close(); } catch (_) {} this.roster(); }
  cast(m, not) { for (const [id, u] of this.conns) if (id !== not && u.c.open) u.c.send(m); }
  roster() {
    if (!this.host) return;
    this.list = [{ id: 'p0', ...this.me }, ...[...this.conns].map(([id, u]) => ({ id, ...u.info })), ...(this.bots || []).map(b => ({ id: 'b:' + b.n, n: b.n, r: b.r, b: 1 }))];
    this.cast({ t: 'list', l: this.list }); this.cb.list(this.list);
  }

  // nama atau sepeda berubah; bots = teman otomatis milik tuan ruang
  hello(me, bots) { this.me = me; if (bots) this.bots = bots; if (!this.on) return; if (this.host) this.roster(); else if (this.up?.open) this.up.send({ t: 'hi', ...me }); }

  send(get, force) {
    const now = performance.now(); if (!this.on || (!force && now - this.sent < RATE)) return; this.sent = now; this.get = get;
    const T = Math.round(now), d = get();
    if (this.host) {
      if (!this.conns.size) return;
      const p = { ...this.latest, p0: [T, d.me] }; for (const [k, s] of d.bots) p['b:' + k] = [T, s];
      this.cast({ t: 'w', c: d.clock, p });
    } else if (this.up?.open) this.up.send({ t: 's', T, s: d.me });
  }
  bell() { if (!this.on) return; if (this.host) this.cast({ t: 'bell', id: 'p0' }); else if (this.up?.open) this.up.send({ t: 'bell' }); }

  // detak: tetap mengirim saat tab tersembunyi, dan mendeteksi yang hilang diam-diam
  beat(g) {
    clearInterval(this.timer); this.heard = performance.now(); let last = performance.now(), had = 0;
    this.timer = setInterval(() => {
      if (g !== this.gen) return; const now = performance.now(), last0 = last, slept = now - last > 5000, guests = had; last = now; had = this.conns.size;
      if (this.get && now - this.sent > 900) this.send(this.get, true);
      if (this.host && guests && now - last0 > 8000) return this.lost(g);       // tuan ruang baru bangun dari tidur: yang lain sudah pindah, susul mereka
      if (slept) { this.heard = now; for (const u of this.conns.values()) u.heard = now; return; }     // perangkat baru bangun: beri kesempatan dulu
      if (this.host) { for (const [id, u] of this.conns) if (now - u.heard > 12000) this.drop(id); }
      else if (now - this.heard > 9000) this.lost(g);
    }, 1000);
  }

  // sambungan putus: masuk lagi dengan kode yang sama, bergiliran supaya tidak berebut jadi tuan ruang
  async lost(g) {
    if (g !== this.gen) return;
    const code = this.code, era = this.era + 1, rank = Math.max(0, this.list.filter(q => !q.b && q.id !== 'p0').findIndex(q => q.id === this.id));
    this.close(); const k = ++this.gen; this.code = code; this.cb.lost();
    await wait(400 + rank * 2500); if (k !== this.gen) return;
    try { await this.enter(code, false, 7, era); if (this.on) this.cb.back(); } catch (e) { this.cb.gone(e.message); }
  }

  close() { this.gen++; clearInterval(this.timer); try { this.up?.close(); this.peer?.destroy(); this.base?.destroy(); } catch (_) {} const me = this.me, bots = this.bots; this.reset(); this.me = me; this.bots = bots; }
}
