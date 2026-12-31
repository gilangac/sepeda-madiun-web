// Musik lobi: aransemen mainan dari lagu "Nasi Pecel Madiun" (E mayor, 112 ketuk per menit), dimainkan dari not oleh kode.
// Tidak ada rekaman yang dimuat. Semua not digambar sekali ke satu potong suara (OfflineAudioContext), lalu potongan itu yang diulang.
const BEAT = 60 / 112, E8 = BEAT / 2, SR = 32000, TAIL = 2, VOL = .5;

/* Satu baris = satu birama: akor | delapan not seperdelapan. "-" menahan not, "." diam, "*" di depan akor = isian lonceng.
   Melodi dibaca dari vokal lagu aslinya: bait, reff, lalu bagian tengah. */
const SCORE = `
E  | E4 - - - . G#4 F#4 E4
F# | F#4 - - E4 C#4 - C#4 E4
B  | F#4 - - - - - . .
B  | . B3 B3 - C#4 C#4 E4 E4
F# | F#4 F#4 F#4 - F#4 G#4 C#4 G#4
B  | F#4 B4 B4 - C#5 C#5 B4 G#4
*E | G#4 F#4 E4 - - - . .
E  | . . E5 E5 E5 B4 C#5 G#4
E  | B4 - - . G#4 G#4 F#4 E4
F# | F#4 F#4 F#4 - F#4 G#4 C#4 G#4
*B | F#4 - - - - - . .
F# | F#4 F#4 F#4 - F#4 G#4 C#4 G#4
B  | F#4 - B4 - B4 C#5 B4 C#5
E  | C#5 B4 B4 - B4 C#5 G#4 C#5
*B | B4 - - - - - . .
E  | E4 - G#4 G#4 G#4 F#4 E4 E4
F#m| F#4 F#4 F#4 F#4 F#4 F#4 E4 D4
A  | C#4 B3 B3 B3 C#4 B3 C#4 E4
E  | E4 - F#4 G#4 G#4 F#4 E4 E4
F#m| F#4 F#4 F#4 F#4 F#4 F#4 E4 D4
A  | C#4 B3 B3 B3 C#4 B3 C#4 E4
*E | E4 - - - - - - .
*E | . . . . . . . .
E  | . . . . C#4 B3 C#4 E4`;
const STEP = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = n => STEP[n.slice(0, -1)] + 12 * (+n.at(-1) + 1), hz = m => 440 * 2 ** ((m - 69) / 12);

async function render() {
  const bars = SCORE.trim().split('\n').map(l => { const [c, n] = l.split('|'), k = c.trim(); return { fill: k[0] === '*', ch: k.replace('*', ''), n: n.trim().split(/\s+/) }; }), L = Math.round(bars.length * 4 * BEAT * SR), mix = new Float32Array(L);
  // satu birama sekali gambar (jauh lebih ringan daripada seluruh lagu sekaligus); ekor suara menyambung ke birama berikutnya, dan yang terakhir ke awal lagu
  for (let i = 0; i < bars.length; i++) { const x = await bar(bars, i), o = Math.round(i * 4 * BEAT * SR); for (let k = 0; k < x.length; k++) mix[(o + k) % L] += x[k]; }
  return mix;
}

function bar(bars, i) {
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new Ctx(1, Math.ceil((4 * BEAT + TAIL) * SR), SR), out = ctx.createGain(); out.gain.value = .5; out.connect(ctx.destination);
  const real = new Float32Array([0, 0, 0, 0, 0, 0]), puls = ctx.createPeriodicWave(real, new Float32Array([0, 1, 0, .22, 0, .07]));      // kotak lembut ala mesin game lama
  // satu nada: serangan cepat, lalu meredup
  const note = (t, f, a, dec, dur, type = 'sine', dest = out) => { const o = ctx.createOscillator(), g = ctx.createGain(); if (type === 'puls') o.setPeriodicWave(puls); else o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .005); g.gain.setTargetAtTime(0, t + .008, dec); g.gain.setTargetAtTime(0, t + dur, .03); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + .25); return o; };
  const toy = (t, m, a, dur) => { const f = hz(m); note(t, f, a, .32, Math.max(dur, .5)); note(t, f * 4, a * .28, .05, .2); note(t, f * 9.2, a * .06, .015, .08); };       // piano mainan/marimba
  const pip = (t, m, a, dur) => { const o = note(t, hz(m), a, .5, dur * .9, 'puls'); if (dur > .4) { const v = ctx.createOscillator(), d = ctx.createGain(); v.frequency.value = 5.5; d.gain.setValueAtTime(0, t + .15); d.gain.linearRampToValueAtTime(hz(m) * .008, t + .4); v.connect(d); d.connect(o.frequency); v.start(t); v.stop(t + dur + .2); } };
  const nb = ctx.createBuffer(1, SR * .1, SR), nd = nb.getChannelData(0); let s = 7; for (let i = 0; i < nd.length; i++) { s = (s * 16807) % 2147483647; nd[i] = s / 1073741823 - 1; }
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500; hp.connect(out);
  const shake = (t, a) => { const b = ctx.createBufferSource(), g = ctx.createGain(); b.buffer = nb; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .008); g.gain.setTargetAtTime(0, t + .012, .016); b.connect(g); g.connect(hp); b.start(t); };
  const tok = (t, f, a) => note(t, f, a, .018, .09), dug = (t, a) => { const o = note(t, 130, a, .07, .25); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(52, t + .09); };

  {
    const b = bars[i], t0 = 0, root = STEP[b.ch.replace('m', '')], tri = [0, b.ch.endsWith('m') ? 3 : 4, 7], low = root + (root > 7 ? 24 : 36), at = q => t0 + q * E8 + (q % 2 ? .018 : 0);      // sedikit goyang di ketukan ganjil
    // melodi satu oktaf di atas vokal; reff memakai suara mesin game
    for (let q = 0; q < 8; q++) { const n = b.n[q]; if (n === '.' || n === '-') continue; let d = 1; while (b.n[q + d] === '-') d++; const m = midi(n) + 12, reff = i >= 7 && i < 15; toy(at(q), m, reff ? .2 : .34, d * E8); if (reff) pip(at(q), m, .11, d * E8); }
    // bas melompat dasar-kuint, petikan akor di sela ketukan
    [0, 7, 7, 0].forEach((k, q) => { note(at(q * 2), hz(low + k), .42, .16, BEAT * .8, 'triangle'); });
    for (const q of [1, 3, 5, 7]) tri.forEach((k, j) => { const m = 52 + ((root + k - 4 + 12) % 12) + 12; note(at(q) + j * .009, hz(m), .062, .07, .2, 'triangle'); });
    for (let q = 0; q < 8; q++) shake(at(q), q % 2 ? .16 : .08); dug(at(0), .4); dug(at(4), .3); tok(at(2), 900, .15); tok(at(6), 900, .15); tok(at(7), 1250, .1);
    if (b.fill) [0, 1, 2, 1].forEach((k, q) => { const m = 76 + ((root + tri[k] - 4 + 12) % 12); note(at(4 + q), hz(m + (q === 2 ? 12 : 0)), .1, .22, .7); });
  }
  return new Promise((ok, no) => { ctx.oncomplete = e => ok(e.renderedBuffer.getChannelData(0)); ctx.startRendering()?.catch?.(no); });
}

export class LobbyMusic {
  constructor(audio) { this.audio = audio; this.want = false; this.src = null; document.addEventListener('visibilitychange', () => this.sync()); }
  // digambar sejak lobi dibuka, supaya langsung siap saat layar disentuh
  play() { this.want = true; let off = false; try { off = localStorage.getItem('madiun_suara') === '0'; } catch (_) {} if (!off && !this.buf) setTimeout(() => { if (this.want && !this.buf) (this.job ||= render()).catch(() => { this.job = null; }); }, 1200); this.sync(); }
  stop() { this.want = false; this.sync(); }
  async sync() {
    const a = this.audio, on = () => this.want && a.on && a.ctx && !document.hidden;
    if (!on()) { if (this.src) { const { s, g } = this.src, t = a.ctx.currentTime, k = document.hidden ? .05 : .45; this.src = null; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, k); s.stop(t + k * 6); } return; }
    if (this.src) return;
    if (!this.buf) { try { const d = await (this.job ||= render()); if (!this.buf) { this.buf = a.ctx.createBuffer(1, d.length, SR); this.buf.getChannelData(0).set(d); this.job = null; } } catch (e) { this.job = null; console.warn('musik lobi', e); return; } if (!on() || this.src) return; }
    const s = a.ctx.createBufferSource(), g = a.ctx.createGain(), t = a.ctx.currentTime; s.buffer = this.buf; s.loop = true; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(VOL, t + .4); s.connect(g); g.connect(a.master); s.start(); this.src = { s, g };
  }
}
