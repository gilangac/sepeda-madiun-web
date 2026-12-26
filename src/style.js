/* Skor gaya: wheelie, lompat, dan aksi di polisi tidur digabung jadi kombo.
   Poin kombo baru aman setelah WINDOW detik tanpa aksi; kalau jatuh sebelum itu, poinnya hilang. */

const WINDOW = 2.6, KEY = 'madiun_gaya';
const fmt = n => Math.round(n).toLocaleString('id-ID');
const sec = t => t.toFixed(1).replace('.', ',');

export class Style {
  constructor() {
    this.total = 0; this.best = { wheelie: 0, combo: 0 };
    try { Object.assign(this.best, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (_) {}
    this.reset(); this.msg = null; this.msgT = 0; this.falls = 0;
  }

  reset() { this.pts = 0; this.mult = 0; this.last = ''; this.rep = 0; this.label = ''; this.hold = 0; this.wh = 0; }

  // aksi yang sama berulang-ulang nilainya menyusut dan tidak menaikkan pengali
  add(kind, label, pts) {
    if (kind === this.last) this.rep++; else { this.rep = 0; this.mult = Math.min(8, this.mult + 1); }
    this.last = kind; this.label = label; this.pts += pts / (1 + this.rep * .7); this.hold = WINDOW;
  }

  say(text, kind, t = 2.2) { this.msg = { text, kind }; this.msgT = t; }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.best)); } catch (_) {} }

  step(dt, r, others) {
    this.msgT = Math.max(0, this.msgT - dt);
    if ((r.falls || 0) !== this.falls) {
      this.falls = r.falls || 0; const lost = this.live();
      this.reset(); this.jump = null; this.say(lost >= 1 ? `Jatuh! −${fmt(lost)}` : 'Jatuh!', 'bad');
    }
    if (r.falling || r.walk) { if (this.wh) this.endWheelie(); return; }
    // wheelie dihitung selama ban depan terangkat dan sepeda melaju
    if (r.wp > .3 && r.v > .8) this.wh += dt; else if (this.wh && r.wp < .15) this.endWheelie();
    // lompatan: dicatat dari lepas landas sampai mendarat
    if (r.air) {
      this.jump = this.jump || { bump: false, over: 0, seen: new Set() };
      if (r.overBump) this.jump.bump = true;
      for (const o of others) if (o.falling && !this.jump.seen.has(o) && Math.hypot(o.x - r.x, o.z - r.z) < .8) { this.jump.seen.add(o); this.jump.over++; }
    } else if (this.jump) {
      const j = this.jump; this.jump = null;
      if (j.over) this.add('teman', 'Lompati teman', 300 * j.over);
      if (j.bump) this.add('polisi', 'Lompat polisi tidur', 150);
      if (!j.over && !j.bump) this.add('lompat', 'Lompat', 40);
    }
    if (r.overBump && !r.air && this.wh > 0) this.add('wpolisi', 'Wheelie polisi tidur', 200);
    if (this.hold > 0 && !this.wh && !r.air && (this.hold -= dt) <= 0) this.bank();
  }

  endWheelie() {
    const t = this.wh; this.wh = 0; if (t < .5) return;
    if (t > this.best.wheelie + .05) { this.best.wheelie = t; this.save(); }
    this.add('wheelie', `Wheelie ${sec(t)} dtk`, this.whPts(t));
  }
  whPts(t) { return 40 * t + 8 * t * t; }              // makin lama makin berharga
  live() { return (this.pts + (this.wh > .5 ? this.whPts(this.wh) : 0)) * Math.max(1, this.mult); }

  bank() {
    const p = Math.round(this.live()), rec = p > this.best.combo; this.total += p;
    if (rec) { this.best.combo = p; this.save(); }
    this.say(`+${fmt(p)}${rec ? ' · rekor kombo!' : ''}`, 'good'); this.reset();
  }

  // teks untuk layar: [baris besar, baris kecil, jenis]
  get text() {
    if (this.wh > .5) return [`Wheelie ${sec(this.wh)} dtk`, `${fmt(this.live())} poin${this.mult > 1 ? ` · ×${this.mult}` : ''}${this.wh > this.best.wheelie ? ' · rekor!' : ''}`, ''];
    if (this.hold > 0) return [this.label, `${fmt(this.pts)}${this.mult > 1 ? ` × ${this.mult}` : ' poin'}`, ''];
    return this.msgT > 0 ? [this.msg.text, '', this.msg.kind] : null;
  }
  get summary() { return `Gaya ${fmt(this.total)}` + (this.best.wheelie ? ` · rekor wheelie ${sec(this.best.wheelie)} dtk` : ''); }
}
