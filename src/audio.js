// Suara: klik freehub saat roda lebih cepat dari kayuhan, desau angin/ban sesuai kecepatan, bunyi mendarat, jatuh, dan bel.
// Klik hub bernada tinggi seperti jangkrik ("iiii"): nada rendahnya dibuang, serangannya dibulatkan, dan semua perubahan volume dihaluskan.
const TAU = Math.PI * 2;
const POE = 90;         // klik per putaran; makin banyak makin rapat dan melengking
const VOL = .9, HUB = .85, WIND = .22;
const AHEAD = .14;      // klik dijadwalkan sejauh ini supaya frame yang tersendat tidak memutus suara

export class RideAudio {
  constructor() { this.ctx = null; this.on = false; this.next = 0; }

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
    // iPhone: tetap bunyi walau sakelar senyap aktif (Safari 17+)
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    const ctx = new Ctx(), sr = ctx.sampleRate;
    // satu klik: nada pendek yang tinggi yang naik halus lalu meredup, tanpa derau
    const n = Math.floor(sr * .022), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const t = i / sr, att = 1 - Math.exp(-t / .0006), end = Math.min(1, (n - i) / (sr * .004));
      d[i] = att * end * (Math.sin(TAU * 4300 * t) * Math.exp(-t / .0032) * .62 + Math.sin(TAU * 5150 * t) * Math.exp(-t / .0024) * .30 + Math.sin(TAU * 3250 * t) * Math.exp(-t / .0020) * .18);
    }
    this.click = b;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = .006; comp.release.value = .22;
    comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(comp);
    const lp1 = ctx.createBiquadFilter(); lp1.type = 'lowpass'; lp1.frequency.value = 7000; lp1.Q.value = .5;
    const hp1 = ctx.createBiquadFilter(); hp1.type = 'highpass'; hp1.frequency.value = 2400; hp1.Q.value = .6;   // buang dengung "oooo"
    this.hub = ctx.createGain(); this.hub.gain.value = 0;
    lp1.connect(hp1); hp1.connect(this.hub); this.hub.connect(this.master);
    this.clickOut = lp1;
    // derau lembut; ujungnya dilebur ke awal supaya putarannya tidak berbunyi "tek"
    const L = sr * 4, X = Math.floor(sr * .5), raw = new Float32Array(L + X);
    let a = 0, c = 0; for (let i = 0; i < raw.length; i++) { a = a * .985 + (Math.random() * 2 - 1) * .015; c = c * .9 + (Math.random() * 2 - 1) * .1; raw[i] = a * 7 + c * .35; }
    const nb = ctx.createBuffer(1, L, sr), nd = nb.getChannelData(0);
    for (let i = 0; i < L; i++) { const k = i / X; nd[i] = k < 1 ? raw[i] * Math.sqrt(k) + raw[L + i] * Math.sqrt(1 - k) : raw[i]; }
    this.noise = nb;
    const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300; lp.Q.value = .4;
    this.wind = ctx.createGain(); this.wind.gain.value = 0;
    src.connect(lp); lp.connect(this.wind); this.wind.connect(this.master); src.start();
    this.windLp = lp;
    this.ctx = ctx;
  }

  toggle() {
    this.init(); if (!this.ctx) return false;
    this.on = !this.on;
    if (this.on && this.ctx.state === 'suspended') this.ctx.resume();
    this.master.gain.setTargetAtTime(this.on ? VOL : 0, this.ctx.currentTime, .12);
    return this.on;
  }

  // mendarat dari lompatan: dentum ban yang pendek dan empuk
  land(k) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(58, t + .12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.38 * k, t + .012); g.gain.setTargetAtTime(0, t + .02, .05);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + .4);
  }

  // bel sepeda "ting": satu ketukan bening yang meredup pelan; hz = nada tiap sepeda, k = keras-lembut (jarak)
  bell(hz = 2350, k = 1) {
    if (!this.on || !this.ctx || k < .03) return;
    const ctx = this.ctx, t = ctx.currentTime + .01, out = ctx.createGain(); out.gain.value = .2 * k; out.connect(this.master);
    // dua nada dasar yang nyaris sama memberi dengung lonceng; nada atas cepat hilang, jadi kesan ketukannya
    for (const [ratio, a, dec] of [[1, .8, .38], [1.0025, .3, .45], [2.41, .28, .14], [3.9, .12, .05]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz * ratio;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .003); g.gain.setTargetAtTime(0, t + .003, dec);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 2.8);
    }
  }

  // jatuh: badan membentur aspal, gesekan pendek, dan dentingan pelan; k = keras-lembut (jarak)
  crash(k = 1) {
    if (!this.on || !this.ctx || k < .03) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.land(1.2 * k);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = .6;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5 * k, t + .05); g.gain.setTargetAtTime(0, t + .12, .16);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 2); s.stop(t + 1);
    for (const [d, hz, a] of [[.10, 1240, .10], [.19, 1710, .07], [.33, 1380, .045]]) {
      const o = ctx.createOscillator(), e = ctx.createGain(); o.type = 'sine'; o.frequency.value = hz * (.96 + Math.random() * .08);
      e.gain.setValueAtTime(0, t + d); e.gain.linearRampToValueAtTime(a * k, t + d + .004); e.gain.setTargetAtTime(0, t + d + .006, .07);
      o.connect(e); e.connect(this.master); o.start(t + d); o.stop(t + d + .6);
    }
  }

  // klakson: dua nada lembut untuk mobil, satu nada pendek untuk motor; k = keras-lembut (jarak)
  horn(big, k = 1) {
    if (!this.on || !this.ctx || k < .03) return;
    const ctx = this.ctx, t0 = ctx.currentTime + .01, lp = ctx.createBiquadFilter(), out = ctx.createGain(); lp.type = 'lowpass'; lp.frequency.value = 1500; out.gain.setValueAtTime(0, t0); lp.connect(out); out.connect(this.master);
    for (const [a, b] of big ? [[0, .3]] : [[0, .11], [.19, .32]]) { out.gain.setTargetAtTime(.13 * k, t0 + a, .012); out.gain.setTargetAtTime(0, t0 + b, .03); }
    for (const hz of big ? [392, 494] : [560]) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz; o.connect(lp); o.start(t0); o.stop(t0 + .7); }
  }

  // dengung mesin kendaraan terdekat: k = keras-lembut, hz = putaran, side = kiri (-1) … kanan (1)
  engine(k, hz, side = 0) {
    if (!this.on || !this.ctx) return; const ctx = this.ctx, now = ctx.currentTime;
    if (!this.eng) {
      const lp = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner?.(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = .3; g.gain.value = 0;
      const os = [1, 2.01, .5].map((m, i) => { const o = ctx.createOscillator(), a = ctx.createGain(); o.type = i ? 'sine' : 'triangle'; o.frequency.value = 60 * m; a.gain.value = [.5, .22, .4][i]; o.connect(a); a.connect(lp); o.start(); return [o, m]; });
      const n = ctx.createBufferSource(), ng = ctx.createGain(); n.buffer = this.noise; n.loop = true; ng.gain.value = .5; n.connect(ng); ng.connect(lp); n.start(0, 1.3);
      lp.connect(g); if (pan) { g.connect(pan); pan.connect(this.master); } else g.connect(this.master); this.eng = { lp, g, pan, os };
    }
    const e = this.eng; e.g.gain.setTargetAtTime(.2 * k, now, .25); if (k < .01) return;
    for (const [o, m] of e.os) o.frequency.setTargetAtTime(hz * m, now, .25); e.lp.frequency.setTargetAtTime(180 + hz * 2.2, now, .3); e.pan?.pan.setTargetAtTime(side * .6, now, .2);
  }

  update(v, wheelW, driveW, back) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    v = Math.abs(v);
    this.wind.gain.setTargetAtTime(WIND * Math.min(1, v * v / 90), now, .45);
    this.windLp.frequency.setTargetAtTime(240 + v * 55, now, .45);
    const rel = wheelW - driveW, live = wheelW > .3 && rel > .15;
    const rate = Math.min(1000, Math.max(0, rel) / TAU * POE);
    // makin rapat kliknya makin pelan tiap klik, jadi keras totalnya rata
    this.hub.gain.setTargetAtTime(live ? HUB * (back ? 1.15 : 1) / Math.sqrt(1 + rate / 90) : 0, now, live ? .07 : .04);
    if (!live) { this.next = now; return; }
    if (this.next < now) this.next = now + .005;
    while (this.next < now + AHEAD) {
      const s = ctx.createBufferSource(); s.buffer = this.click; s.playbackRate.value = .985 + Math.random() * .03;
      const gn = ctx.createGain(); gn.gain.value = .92 + Math.random() * .08;
      s.connect(gn); gn.connect(this.clickOut); s.start(this.next);
      this.next += (1 / rate) * (.985 + Math.random() * .03);
    }
  }
}
