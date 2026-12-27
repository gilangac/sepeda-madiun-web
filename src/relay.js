/* Jalur cadangan main bareng: pesan lewat broker MQTT publik (WebSocket), dipakai bila jaringan memblokir WebRTC.
   Klien MQTT 3.1.1 sekecil mungkin (QoS 0). Isi pesan dienkripsi dengan kunci dari kode ruang, topiknya berupa hash. */

export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = b => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join('');
export const token = () => hex(crypto.getRandomValues(new Uint8Array(8)));

const keys = new Map();
function secret(code) {
  if (!keys.has(code)) keys.set(code, (async () => {
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('sepeda-madiun-v1'), iterations: 120000 }, base, 384));
    return { room: 'sepedamadiun/' + hex(bits.slice(0, 16)), key: await crypto.subtle.importKey('raw', bits.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']) };
  })());
  return keys.get(code);
}

function packet(type, ...parts) {
  const body = parts.flatMap(p => p instanceof Uint8Array ? [p] : [Uint8Array.from(p)]), n = body.reduce((s, p) => s + p.length, 0), len = [];
  let k = n; do { let b = k % 128; k = k >> 7; if (k) b |= 128; len.push(b); } while (k);
  const out = new Uint8Array(1 + len.length + n); out[0] = type; out.set(len, 1); let i = 1 + len.length; for (const p of body) { out.set(p, i); i += p.length; } return out;
}
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

// satu sambungan ke satu broker; menyambung lagi sendiri sampai close()
export class Line {
  constructor(url, code, subs, onMsg) { this.url = url; this.code = code; this.subs = subs; this.onMsg = onMsg; this.ok = false; this.dead = !(window.crypto && crypto.subtle && window.WebSocket); this.ready = new Promise(r => { this.up = r; }); if (!this.dead) this.dial(); }
  async dial() {
    const S = await secret(this.code); if (this.dead) return; this.S = S;
    let ws; try { ws = new WebSocket(this.url, 'mqtt'); } catch (_) { return; } ws.binaryType = 'arraybuffer'; this.ws = ws; let buf = new Uint8Array(0);
    const slow = setTimeout(() => { if (!this.ok) ws.close(); }, 9000);
    ws.onopen = () => ws.send(packet(0x10, str('MQTT'), [4, 2, 0, 30], str('sm' + token())));
    ws.onmessage = e => {
      const d = new Uint8Array(e.data), n = new Uint8Array(buf.length + d.length); n.set(buf); n.set(d, buf.length); buf = n;
      while (buf.length > 1) {
        let len = 0, m = 1, i = 1, b; do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * m; m *= 128; } while (b & 128);
        if (buf.length < i + len) return; const type = buf[0] >> 4, p = buf.slice(i, i + len); buf = buf.slice(i + len);
        if (type === 2) { if (p[1]) { ws.close(); return; } ws.send(packet(0x82, [0, 1], ...this.subs.map(s => [...str(S.room + s), 0]))); }
        else if (type === 9) { this.ok = true; clearTimeout(slow); this.up(true); }
        else if (type === 3) { const t = (p[0] << 8) | p[1]; this.open(dec.decode(p.slice(2, 2 + t)).slice(S.room.length), p.slice(2 + t)); }
      }
    };
    const ping = setInterval(() => { if (ws.readyState === 1) ws.send(packet(0xC0)); }, 20000);
    ws.onclose = () => { clearInterval(ping); clearTimeout(slow); this.ok = false; if (!this.dead && this.ws === ws) this.again = setTimeout(() => this.dial(), 2500); };
  }
  async open(topic, d) {
    if (d.length < 29 || d.length > 60000) return;
    try { const m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12), additionalData: enc.encode(topic) }, this.S.key, d.slice(12)))); if (!this.dead && m) this.onMsg(topic, m, this); } catch (_) {}
  }
  async pub(topic, m) {
    if (!this.ok || this.ws.bufferedAmount > 30000) return;                                              // jaringan tersendat: lewati, jangan menumpuk
    const iv = crypto.getRandomValues(new Uint8Array(12)), d = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(topic) }, this.S.key, enc.encode(JSON.stringify(m))));
    if (this.ok) this.ws.send(packet(0x30, str(this.S.room + topic), iv, d));
  }
  redial() { clearTimeout(this.again); const w = this.ws; this.ws = null; this.ok = false; try { w?.close(); } catch (_) {} if (!this.dead) this.dial(); }
  close() { this.dead = true; clearTimeout(this.again); this.ok = false; try { this.ws?.close(); } catch (_) {} }
}
