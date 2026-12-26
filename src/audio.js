// Suara: klik freehub saat roda lebih cepat dari kayuhan, dan desau angin/ban sesuai kecepatan.
const TAU = Math.PI * 2;
const POE = 54;
const VOL = 1;

export class RideAudio {
  constructor() { this.ctx = null; this.on = false; this.next = 0; }

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
    // iPhone: tetap bunyi walau sakelar senyap aktif (Safari 17+)
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    const ctx = new Ctx(), sr = ctx.sampleRate;
    const n = Math.floor(sr * .012), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      d[i] = (Math.random() * 2 - 1) * Math.exp(-t / .0008) * .8 + Math.sin(TAU * 3300 * t) * Math.exp(-t / .0024) * .7
        + Math.sin(TAU * 4300 * t) * Math.exp(-t / .0018) * .55 + Math.sin(TAU * 7600 * t) * Math.exp(-t / .0009) * .3;
    }
    this.click = b;
    // kompresor agar bisa dikeraskan tanpa pecah (speaker HP)
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = .002; comp.release.value = .12;
    comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = VOL; this.master.connect(comp);
    // klik freehub: diperkeras + sedikit ditonjolkan di ~3 kHz agar nyaring di speaker kecil
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 3200; pk.Q.value = 1.1; pk.gain.value = 7;
    const cg = ctx.createGain(); cg.gain.value = 2.6;
    hp.connect(pk); pk.connect(cg); cg.connect(this.master);
    this.clickOut = hp;
    const nb = ctx.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0);
    let last = 0; for (let i = 0; i < nd.length; i++) { last = last * .97 + (Math.random() * 2 - 1) * .03; nd[i] = last * 6; }
    const src = ctx.createBufferSource(); src.buffer = nb; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    this.wind = ctx.createGain(); this.wind.gain.value = 0;
    src.connect(lp); lp.connect(this.wind); this.wind.connect(this.master); src.start();
    this.windLp = lp;
    this.ctx = ctx;
  }

  toggle() {
    this.init(); if (!this.ctx) return false;
    this.on = !this.on;
    if (this.on && this.ctx.state === 'suspended') this.ctx.resume();
    this.master.gain.value = this.on ? VOL : 0;
    return this.on;
  }

  update(v, wheelW, driveW, back) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.wind.gain.setTargetAtTime(Math.min(.5, v * v * .004), now, .2);
    this.windLp.frequency.setTargetAtTime(300 + v * 90, now, .2);
    const rel = wheelW - driveW;
    if (!(wheelW > .3 && rel > .15)) { this.next = now; return; }
    const rate = Math.min(1100, rel / TAU * POE);
    if (this.next < now) this.next = now + .005;
    const g = Math.min(1, .45 + rel * .03) * (back ? 1.3 : 1);
    while (this.next < now + .09) {
      const s = ctx.createBufferSource(); s.buffer = this.click; s.playbackRate.value = .94 + Math.random() * .12;
      const gn = ctx.createGain(); gn.gain.value = g * (.75 + Math.random() * .25);
      s.connect(gn); gn.connect(this.clickOut); s.start(this.next);
      this.next += (1 / rate) * (.93 + Math.random() * .14);
    }
  }
}
