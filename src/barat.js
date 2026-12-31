import * as THREE from 'three';
import { GeoBuf, canvasTex } from './geo.js';
import { Shape } from './landmarks.js';

/* Sisi barat Jl. Pahlawan di seberang Plaza Lawu, dari utara ke selatan: Hotel Merdeka (No. 42), Jl. Merapi, BNI KCP
   Pahlawan (No. 44), lalu di selatan Timbul Jaya Plaza deretan ATM dan BRI Kantor Cabang Madiun (No. 50).
   Letak dan denah dari OSM. Muka hotel mengikuti foto; kedua bank TIDAK punya foto rujukan: bentuknya sederhana dan
   tingginya perkiraan, tandanya hanya tulisan. Rujukan ada di docs/jalan-pahlawan.md. */

const SPOT = { front: [325.79, -314.46], back: [310.9, -287.49], wing: [293.27, -254.96], bni: [283.32, -235.24], bri: [229.84, -178.59] };
const ATM = [[303.08, 'BNI'], [308.54, 'BCA'], [314.02, 'BRI']], ATMZ = -173.9;       // OSM: z -176,5; digeser 2,6 m ke selatan dari papan Samudra
const YARDS = [[326.2, -314.4, 334.6, -314.4, 331.6, -279.5, 316.5, -279.5, 316.5, -288.8, 324, -289], [308.4, -232.6, 323.4, -231, 325, -215.6, 306.6, -215.6], [283.4, -174, 300, -176.6, 319, -174.6, 316.4, -154.6, 281.7, -155]];

export function prepBarat(map) {
  const B = {}; for (const [k, [x, z]] of Object.entries(SPOT)) { const b = map.buildings.find(b => Math.hypot(b.p[0] - x, b.p[1] - z) < .6); if (!b) return null; B[k] = b; }
  for (const k of ['front', 'wing', 'bni', 'bri']) { B[k].skip = 1; B[k].k = 'custom'; }
  B.back.h = 3.4;                                                              // foto: di belakang muka kaca hanya tampak atap genteng rendah
  for (const p of YARDS) map.areas.push({ t: 'paved', p });
  return { B, yards: YARDS };
}

const CELL = { NAME: [0, 0, 640, 84], BAY: [648, 0, 168, 120], LOBBY: [824, 0, 192, 120], BNI: [0, 92, 480, 96], BRI: [0, 196, 480, 96], TBNI: [490, 130, 130, 270], TBRI: [628, 130, 130, 270], ABNI: [766, 130, 80, 140], ABCA: [850, 130, 80, 140], ABRI: [934, 130, 80, 140], WING: [0, 300, 230, 150], SHOP: [238, 300, 244, 150], WIN: [766, 280, 150, 120] };
function picture(lite) {
  const k = lite ? .5 : 1;
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45, alphaTest: .4, map: canvasTex(1024 * k, 512 * k, g => {
    g.clearRect(0, 0, 1024, 512); g.scale(k, k);
    const cell = (n, f) => { const [x, y, w, h] = CELL[n]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); }, R = (c, ...a) => { g.fillStyle = c; g.fillRect(...a); };
    const text = (s, x, y, size, c, max, font = '"Arial Black", Arial, sans-serif') => { g.font = `900 ${size}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(s, x, y, max); };
    // huruf merah berkait dan tanda M kelabu yang disederhanakan
    cell('NAME', (w, h) => { for (let i = 0; i < 4; i++) R('#6b6d70', 6 + i * 17, 12 + (i % 3 ? 14 : 0), 12, 60 - (i % 3 ? 14 : 0)); R('#6b6d70', 4, 66, 68, 7); text('HOTEL MERDEKA', 362, h / 2 + 3, 66, '#c3262b', 540, 'Rockwell, "Roboto Slab", Georgia, serif'); });
    const glass = (w, h, a, b) => { const q = g.createLinearGradient(0, 0, w * .4, h); q.addColorStop(0, a); q.addColorStop(1, b); g.fillStyle = q; g.fillRect(0, 0, w, h); };
    // foto: tiap ruas berkaca lebar dengan kusen hitam yang palangnya naik turun
    cell('BAY', (w, h) => { glass(w, h, '#a9bcc0', '#5d6b6b'); g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(20, h); g.lineTo(80, 0); g.lineTo(116, 0); g.lineTo(56, h); g.fill(); R('#1d1f20', 0, 0, w, 4); R('#1d1f20', 0, h - 4, w, 4); for (let i = 0; i <= 4; i++) R('#1d1f20', i * 42 - 2, 0, 4, h); for (let i = 0; i < 4; i++) { R('#1d1f20', i * 42, i % 2 ? 28 : 46, 42, 3); R('#1d1f20', i * 42, i % 2 ? 84 : 98, 42, 3); } });
    cell('LOBBY', (w, h) => { glass(w, h, '#1b1f20', '#33352f'); for (const [x, y] of [[20, 20], [70, 30], [120, 18], [160, 32]]) { R('rgba(255,214,140,.75)', x, y, 16, 4); } R('#4d4a3f', 0, 84, w, 36); for (let i = 0; i <= 4; i++) R('#0f1112', i * 48 - 2, 0, 4, h); R('rgba(190,205,205,.16)', 8, 0, 30, h); R('rgba(190,205,205,.12)', 104, 0, 34, h); });
    const sign = (n, bg, bar, a, b) => cell(n, (w, h) => { R(bg, 0, 0, w, h); R(bar, 0, h - 10, w, 10); text(a, 92, h / 2 - 3, 52, '#fff', 160); text(b, 326, h / 2 - 3, 25, '#fff', 288); });
    sign('BNI', '#0b6a70', '#e8772e', 'BNI', 'KCP PAHLAWAN MADIUN'); sign('BRI', '#0d4f97', '#f4f6f8', 'BRI', 'KANTOR CABANG MADIUN');
    const totem = (n, bg, bar, a, b) => cell(n, (w, h) => { R(bg, 0, 0, w, h); R(bar, 0, 150, w, 8); text('BANK', w / 2, 46, 26, '#fff', 110); text(a, w / 2, 100, 50, '#fff', 112); text('ATM', w / 2, 192, 34, '#fff', 100); text(b, w / 2, 240, 15, '#fff', 118); });
    totem('TBNI', '#0b6a70', '#e8772e', 'BNI', 'Jl. Pahlawan 44'); totem('TBRI', '#0d4f97', '#f4f6f8', 'BRI', 'Jl. Pahlawan 50');
    for (const [n, bg, a] of [['ABNI', '#0b6a70', 'BNI'], ['ABCA', '#1a5ba6', 'BCA'], ['ABRI', '#0d4f97', 'BRI']]) cell(n, (w, h) => { R(bg, 0, 0, w, h); text('ATM ' + a, w / 2, 16, 14, '#fff', 74); R('#26333a', 6, 32, w - 12, h - 32); R('#5e7780', 10, 36, 28, h - 40); R('#44596190', 42, 36, 28, h - 40); R('#d9dee0', 38, 32, 4, h - 32); });
    // foto malam: sayap kamar putih, selasar bertingkat dengan pagar biru dan pintu biru
    cell('WING', (w, h) => { R('#8f8f8c', 0, 0, w, h); R('#e9e6df', 0, 0, w, 10); for (const x of [14, 90, 166]) { R('#4f86a8', x, 32, 26, 90); R('#39454b', x + 32, 44, 28, 40); R('#dfe5e4', x + 31, 62, 30, 2); } R('#ece8e0', 74, 0, 9, h); R('#ece8e0', 150, 0, 9, h); for (let x = 2; x < w; x += 8) R('#4b88b4', x, 96, 2, 44); R('#4b88b4', 0, 92, w, 5); R('#efece5', 0, 138, w, 12); });
    cell('SHOP', (w, h) => { glass(w, h, '#7f9aa3', '#2f4047'); for (let i = 0; i <= 4; i++) R('#dfe3e4', i * 61 - 2, 0, 5, h); R('#dfe3e4', 0, 34, w, 4); R('#dfe3e4', 0, 0, w, 5); R('#c9ced0', 0, h - 12, w, 12); R('#1b2428', 118, 38, 5, h - 50); });
    cell('WIN', (w, h) => { R('#eef0ef', 0, 0, w, h); R('#2f424b', 10, 26, w - 20, 66); R('#5f7d89', 14, 30, 38, 58); for (const x of [53, 97]) R('#dfe3e4', x, 26, 4, 66); R('#cfd3d3', 4, 94, w - 8, 7); });
  }, false) });
}

export function buildBarat(map, kit, plan) {
  const { sector, facade, circle, poly, walls, hipOn, matte, roofM, lite, frame } = kit, { B } = plan, c = h => { const q = new THREE.Color(h); return { r: q.r, g: q.g, b: q.b }; };
  const cream = c('#efe3cd'), tan = c('#cdb088'), white = c('#f4f2ec'), stone = c('#7d7a70'), dark = c('#24272a'), tile = c('#b04a30'), leaf = c('#4a7a34'), leaf2 = c('#6b9440'), one = c('#ffffff'), roof = c('#9b978f'), steel = c('#c9cdd0'), pm = picture(lite);
  const P = (b, i) => [b.p[i * 2], b.p[i * 2 + 1]], mid = b => [b.p.reduce((q, v, i) => i % 2 ? q : q + v, 0) * 2 / b.p.length, b.p.reduce((q, v, i) => i % 2 ? q + v : q, 0) * 2 / b.p.length];
  const paint = pic => (F, u0, u1, v, y0, y1, k, rep = 1) => {               // gambar tegak; kiri-kanan menurut orang yang melihat dari luar
    const n = F.out, l = Math.hypot(...n), a = F.f(u0, v), b = F.f(u1, v), flip = (b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] < 0, [A, D] = flip ? [b, a] : [a, b], [x, y, w, h] = CELL[k], e = 1, p = t => [A[0] + (D[0] - A[0]) * t, A[1] + (D[1] - A[1]) * t];
    for (let i = 0; i < rep; i++) { const q = p(i / rep), r = p((i + 1) / rep), U = [(x + e) / 1024, (x + w - e) / 1024], V = [1 - (y + h - e) / 512, 1 - (y + e) / 512]; pic.face([[q[0], y0, q[1]], [r[0], y0, r[1]], [r[0], y1, r[1]], [q[0], y1, q[1]]], [n[0] / l, 0, n[1] / l], [[U[0], V[0]], [U[1], V[0]], [U[1], V[1]], [U[0], V[1]]], one); }
  };
  const area = (F, u0, u1, v0, v1) => poly([...F.f(u0, v0), ...F.f(u1, v0), ...F.f(u1, v1), ...F.f(u0, v1)]);

  /* ===== Hotel Merdeka: dua lantai, lantai atas berkaca penuh menjorok, kanopi masuk dengan dua tanjakan ===== */
  {
    const b = B.front, F = facade(P(b, 0), P(b, 1), mid(b)), f = F.f, L = F.L, S = sector(322, -298, 42), s = new Shape(), pic = new GeoBuf(true), rf = new GeoBuf(true), put = paint(pic), D = -9.6, n = lite ? 8 : 12;
    s.bx(f, 0, L, D, 0, 0, 1, cream); s.bx(f, -.04, L + .04, D, .05, .62, .92, stone);
    s.bx(f, .5, L - .5, D, -1.6, 1, 3.8, c('#d9cbb2')); put(F, .6, L - .6, -1.56, 1, 3.75, 'LOBBY', 5);
    // lantai atas: pelat lebar, kaca di antara tiang cokelat muda, lisplang tempat nama hotel
    s.bx(f, -1.5, L + 1.5, D, 1.5, 3.8, 4.95, cream, true); s.bx(f, -.9, L + .9, D, .8, 4.95, 7.9, tan); s.bx(f, -1.3, L + 1.3, D, 1.3, 7.9, 9.2, cream, true); s.bx(f, -1.34, L + 1.34, D, 1.34, 7.9, 8.06, tan); s.bx(f, -1, L + 1, D + .3, 1, 9.2, 9.24, roof);
    const m = 6, w = (L + 1.8) / m; for (let i = 0; i < m; i++) put(F, -.9 + i * w + .2, -.9 + (i + 1) * w - .2, .83, 4.97, 7.88, 'BAY');
    for (let i = 0; i <= m; i++) { const u = Math.min(L - .35, Math.max(.35, -.9 + i * w)); s.bx(f, u - .2, u + .2, -.4, 0, 1, 3.8, cream); }
    for (const [A, Z] of [[f(-.9, D), f(-.9, .8)], [f(L + .9, .8), f(L + .9, D)]]) { const G = facade(A, Z, f(L / 2, -4)); put(G, .3, G.L - .3, .03, 4.97, 7.88, 'BAY', 2); put(facade(A, Z, f(L / 2, -4)), .5, G.L - .5, -.85, 1, 3.75, 'LOBBY', 2); }
    put(F, .4, 10.6, 1.38, 8.02, 9.14, 'NAME');
    // kotak tanaman di antara tiang
    for (const [a, z] of [[.4, 6.6], [17.6, L - .4]]) { s.bx(f, a, z, -.1, .55, .9, 1.35, stone); for (let u = a + .35; u < z; u += .7) { const q = f(u, .22); s.ball([q[0], 1.42, q[1]], .3, 6, 4, Math.round(u * 3) % 2 ? leaf : leaf2); } }
    // kanopi: u 7..17, tiang batu miring, limas kaca hijau di atasnya
    const a = 7.2, z = 17, V = 5.6; s.bx(f, a, z, 0, V, 3.75, 4.7, white, true); s.bx(f, a - .05, z + .05, 0, V + .05, 3.75, 3.87, tan); s.bx(f, a + .3, z - .3, .1, V - 1, 0, 1, stone); s.bx(f, a + .3, z - .3, .1, V - 1, 1, 1.05, c('#b7aa92'));
    for (const u of [a + .8, z - .8]) { const q = f(u, V - .9), o = f(u, V - .45); s.limb([o[0], 0, o[1]], [q[0], 3.76, q[1]], .42, .34, 4, stone); }
    { const o = f(12.1, 3), q = (u, v, y) => { const e = f(12.1 + u, 3 + v); return [e[0], y, e[1]]; }, t = c('#7fc3b4'); for (const [u, v] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const e = q(u, v, 0), N = [e[0] - o[0], 1.1, e[2] - o[1]]; s.flat([q(u * 1.5 - v * 1.5, v * 1.5 + u * 1.5, 4.7), q(u * 1.5 + v * 1.5, v * 1.5 - u * 1.5, 4.7), q(0, 0, 5.75)], N, t); s.flat([q(u * 1.5 + v * 1.5, v * 1.5 - u * 1.5, 4.7), q(u * 1.5 - v * 1.5, v * 1.5 + u * 1.5, 4.7), q(0, 0, 5.75)], N, t); } }
    // tanjakan di kedua sisi, berdinding rendah
    for (const [u0, u1] of [[a + .3, a - 5.4], [z - .3, z + 5.4]]) {
      const q = (u, v, y) => { const e = f(u, v); return [e[0], y, e[1]]; }, up = [0, 1, 0], v0 = 1.7, v1 = V - 1.1, top = [q(u0, v0, 1.02), q(u0, v1, 1.02), q(u1, v1, .03), q(u1, v0, .03)];
      s.flat(u1 > u0 ? top.reverse() : top, up, c('#a8623f')); const o = F.out;
      for (const v of [v0, v1]) for (const e of [1, -1]) { const w0 = [q(u0, v + e * .1, 0), q(u1, v + e * .1, 0), q(u1, v + e * .1, .3), q(u0, v + e * .1, 1.45)]; s.flat((u1 > u0) === (e > 0) ? w0 : w0.reverse(), [o[0] * e, 0, o[1] * e], stone); }
      for (const v of [v0, v1]) { const t = [q(u0, v - .1, 1.45), q(u0, v + .1, 1.45), q(u1, v + .1, .3), q(u1, v - .1, .3)]; s.flat(u1 > u0 ? t.reverse() : t, up, cream); }
      area(F, Math.min(u0, u1), Math.max(u0, u1), v0 - .12, v1 + .12);
    }
    area(F, a + .2, z - .2, 0, V - .3); area(F, -.2, L + .2, D, .55);
    // taman kecil di depan kanopi: tiang bendera, palem, perdu, pot merah
    s.bx(f, 2.4, 22, 5.7, 6.75, 0, .16, white); s.bx(f, 2.55, 21.85, 5.8, 6.65, .16, .2, leaf2); area(F, 2.4, 22, 5.7, 6.75);
    { const q = f(11.6, 6.2); s.limb([q[0], .1, q[1]], [q[0], 11, q[1]], .05, .03, 6, steel); const r = f(10.2, 6.25); s.turn(r[0], r[1], [[.2, .2], [.3, .75], [0, .76]], n, c('#b3262c')); for (let i = 0; i < 7; i++) { const A = i * .9; s.limb([r[0], .75, r[1]], [r[0] + Math.cos(A) * .45, 1.35, r[1] + Math.sin(A) * .45], .05, .01, 3, c('#c9c35a')); } }
    for (let u = 12.6; u < 16; u += .55) { const q = f(u, 6.2); s.ball([q[0], .42, q[1]], .34, 6, 4, leaf); }
    for (const [u, h] of [[4.2, 2.3], [18.4, 1.9], [20.6, 3.4]]) { const q = f(u, 6.2); s.turn(q[0], q[1], [[.1, .2], [.1, .4], [.55, .6], [.42, h * .6], [.02, h]], 8, leaf); }
    for (const [u, k] of [[7.4, .62], [16.6, .6]]) map.trees.push([...f(u, 6.15), k, 2]); map.trees.push([...f(27.5, 3.4), 1, 0]);

    /* sayap kamar tiga lantai di selatan hotel (foto malam); letak menurut denah OSM */
    const W = B.wing, H = 9.9, cnt = W.p.length / 2; s.prism(W.p, 0, H, c('#e9c6a4'), roof);
    for (let i = 0; i < cnt; i++) { const G = facade(P(W, i), P(W, (i + 1) % cnt), mid(W)); if (G.L < 5) continue; for (let y = 0; y < 3; y++) { put(G, .5, G.L - .5, .05, y * 3.3 + .1, y * 3.3 + 3.2, 'WING', Math.max(1, Math.round((G.L - 1) / 5))); if (y) s.bx(G.f, .3, G.L - .3, 0, .5, y * 3.3 - .1, y * 3.3 + .1, white, true); } }
    { const A = P(W, 1), Z = P(W, 2), g0 = frame(A[0], A[1], Math.atan2(Z[1] - A[1], Z[0] - A[0])), e = Math.hypot(Z[0] - A[0], Z[1] - A[1]); hipOn(rf, g0, -.8, e + .8, -.8, 14.2, H - .05, H + 2.7, tile); }
    poly(W.p); S.add(s, matte); S.add(pic, pm, false); S.add(rf, roofM);
  }

  const bank = (b, i, H, T, floors, x, z, rad) => {                          // gedung bank sederhana: dinding putih, muka kaca, lisplang bernama
    const N = b.p.length / 2, F = facade(P(b, i), P(b, (i + 1) % N), mid(b)), f = F.f, L = F.L, S = sector(x, z, rad), s = new Shape(), pic = new GeoBuf(true), put = paint(pic);
    s.prism(b.p, 0, H, white, roof); s.prism(b.p, H, H + .02, white, roof);
    for (let j = 0; j < N; j++) { const G = facade(P(b, j), P(b, (j + 1) % N), mid(b)); if (j === i || G.L < 6) continue; for (let y = 0; y < floors; y++) put(G, 1, G.L - 1, .04, y * 3.6 + .8, y * 3.6 + 3.2, 'WIN', Math.round((G.L - 2) / 4)); }
    put(F, .8, L - .8, .05, .15, 3.2, 'SHOP', Math.max(2, Math.round(L / 5))); if (floors > 1) put(F, .8, L - .8, .05, 4.6, 7.2, 'SHOP', Math.round(L / 4));
    s.bx(f, -.1, L + .1, 0, .7, H - 1.3, H + .5, T, true); s.bx(f, -.1, L + .1, -.5, 0, H, H + .5, T); s.bx(f, L / 2 - 2.6, L / 2 + 2.6, 0, 2.6, 3.25, 3.55, white, true); for (const u of [-2.3, 2.3]) { const q = f(L / 2 + u, 2.3); s.limb([q[0], 0, q[1]], [q[0], 3.26, q[1]], .11, .11, 8, steel); circle(q[0], q[1], .14); }
    s.bx(f, L / 2 - 2.4, L / 2 + 2.4, 0, 2, 0, .1, c('#a9a79f')); poly(b.p); return { S, s, pic, put, F, done() { S.add(s, matte); S.add(pic, pm, false); } };
  };
  const totem = (o, x, z, a, k, T) => { const q = frame(x, z, a), G = [facade(q(.12, -.75), q(.12, .75), q(-1, 0)), facade(q(-.12, -.75), q(-.12, .75), q(1, 0))]; o.s.bx(q, -.22, .22, -.85, .85, 0, .5, stone); o.s.bx(q, -.12, .12, -.75, .75, .5, 5, T, true); for (const g of G) o.put(g, 0, g.L, .02, 1.9, 4.95, k); poly([...q(-.22, -.85), ...q(.22, -.85), ...q(.22, .85), ...q(-.22, .85)]); };
  const south = -1.45;                                                       // papan menghadap utara dan selatan, terbaca dari jalan
  const teal = c('#0b6a70'), blue = c('#0d4f97');

  /* ===== BNI KCP Pahlawan: muka timur, ATM di sudut tenggara (OSM) ===== */
  { const b = B.bni, k = [...Array(b.p.length / 2).keys()].reduce((q, i) => { const x = j => (P(b, j)[0] + P(b, (j + 1) % (b.p.length / 2))[0]) / 2; return x(i) > x(q) ? i : q; }, 0), o = bank(b, k, 4.8, teal, 1, 305, -224, 26); o.put(o.F, o.F.L / 2 - 4.2, o.F.L / 2 + 4.2, .73, 3.65, 5.2, 'BNI'); totem(o, 322.6, -222.6, south, 'TBNI', teal);
    const e = o.F.f(o.F.L, 0)[1] > o.F.f(0, 0)[1] ? o.F.L - 2.2 : .4; o.s.bx(o.F.f, e, e + 1.8, 0, .5, 0, 2.95, teal); o.put(o.F, e + .1, e + 1.7, .53, .1, 2.9, 'ABNI'); o.done(); }

  /* ===== BRI Kantor Cabang Madiun: mundur sekitar 45 m dari jalan; deretan ATM di depannya ===== */
  { const o = bank(B.bri, 1, 8, blue, 2, 286, -167, 46); o.put(o.F, o.F.L / 2 - 4.6, o.F.L / 2 + 4.6, .73, 6.75, 8.45, 'BRI'); totem(o, 314.4, -159, south, 'TBRI', blue);
    for (const [x, n] of ATM) { const q = frame(x, ATMZ, .09), G = facade(q(-.9, 1), q(.9, 1), q(0, 0)); o.s.bx(q, -.95, .95, -1, 1, 0, 2.75, n === 'BNI' ? teal : blue); o.s.bx(q, -1.1, 1.1, -1.15, 1.35, 2.75, 2.95, white, true); o.put(G, .1, G.L - .1, .03, .1, 2.7, 'A' + n); poly([...q(-.95, -1), ...q(.95, -1), ...q(.95, 1), ...q(-.95, 1)]); } o.done(); }
}
