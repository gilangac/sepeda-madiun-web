// Fisika sepeda sederhana: tenaga kayuh dibatasi torsi & kadens, hambatan gulir + udara,
// model sepeda kinematik untuk belok, miring sesuai gaya sentrifugal, lompat, wheelie, menuntun sepeda maju/mundur, dan jatuh saat menabrak.
import { bumpH, TABLE_L } from './bumps.js';
import { plateAt } from './pelataran.js';
import { deckAt } from './jembatan.js';

const G = 9.81;
export const WALK_MAX = 2.2;   // teman yang mengejar sambil menuntun
const WALK = 1.0, WALK_F = 1.35, WALK_FAST = 1.95;   // menuntun: mundur, maju, maju cepat (m/s)
const WHEELIE = .62;   // sudut ban depan terangkat (radian, ±35°)
const ROAD_Y = .034;    // tinggi permukaan jalan di world.js (0,02–0,045)
const PREP = .12;      // ancang-ancang sebelum roda lepas dari tanah (detik)

const WOB_V = 5, BUMP_FALL_V = 8.6;   // polisi tidur: mulai oleng, dan jatuh (m/s; ±18 dan ±31 km/jam)
const FALL_V = 2.4;                  // kecepatan tumbukan (m/s) yang membuat jatuh; senggolan pelan tidak
const FALL_A = 1.25, FALL_UP = .9;   // sudut sepeda rebah; lama bangkit (detik)
const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export class Ride {
  constructor({ x, z, h }, bike) {
    this.x = x; this.z = z; this.h = h;
    this.v = 0; this.steer = 0; this.leanA = 0;
    this.crankW = 0; this.mass = 75 + 11;
    this.bike = bike;
    this.hit = 0;
    // walk: sedang menuntun; auto: turun karena rem ditahan (kayuh = langsung naik lagi); off: diminta turun, rem dulu sampai berhenti
    this.walk = this.auto = this.off = false; this.hold = this.walkT = 0;      // turun dari sepeda dan menuntun
    this.tapT = 9; this.tapN = 0; this.tapGap = .3; this.rush = this.sway = 0;    // kayuh berdiri, lihat tap()
    this.hops = 0; this.land();
  }

  /* ---------- kayuh berdiri: tombol kayuh diketuk cepat berulang ---------- */
  tap() {
    if (this.tapT < .5) { this.tapGap += (this.tapT - this.tapGap) * (this.tapN > 1 ? .4 : 1); this.tapN++; } else this.tapN = 1;
    this.tapT = 0;
  }
  // seberapa kuat ketukannya: 0 = tidak berdiri, makin rapat makin mendekati 1
  tapPower(dt) {
    if ((this.tapT += dt) > .5) this.tapN = 0;
    return this.tapN < 3 ? 0 : .45 + .55 * Math.max(0, Math.min(1, (.42 - this.tapGap) / .22));
  }
  // rush = sikap berdiri 0..1; sway = sepeda dibuang ke sisi berlawanan dari kaki yang sedang menginjak
  stepRush(dt, want) {
    this.rush += (want - this.rush) * Math.min(1, dt * (want > this.rush ? 6 : 3.5)); if (this.rush < .002) this.rush = 0;
    this.sway = -.27 * this.rush * Math.cos(this.bike.crankA - this.bike.crankLevel) * (this.air ? .3 : 1);
  }

  /* ---------- lompat (bunny hop) ---------- */
  land() { this.y = 0; this.vy = 0; this.air = false; this.prep = 0; this.pitch = 0; this.stand = 0; this.dip = 0; this.landed = 0; this.wp = 0; this.falling = false; this.fall = null; this.inv = 0; this.gy = this.gp = 0; this.wob = 0; this.bumped = 0; this.overBump = false; }

  /* ---------- jatuh ---------- */
  // v = kecepatan sisa setelah tumbukan (negatif = terpental ke belakang)
  crash(v) {
    if (this.falling || this.inv > 0 || this.walk) return false;
    this.spin = this.v / this.bike.wheelR; this.v = v;
    this.falling = true; this.falls = (this.falls || 0) + 1; this.off = false; this.hold = 0; this.prep = 0;
    // f = 0 menempel di sepeda … 1 tengkurap di aspal; a = sudut sepeda; c = seberapa lepas pengendara dari kemiringan sepeda
    this.fall = { t: 0, lie: 1.4 + Math.random() * .6, yaw: (Math.random() - .5) * 1.1, f: 0, a: 0, c: 0, h: 0 };
    return true;
  }

  stepFall(dt, colliders, radius) {
    const F = this.fall, b = this.bike; F.t += dt;
    this.stepHop(dt);
    const down = Math.min(1, F.t / .45), up = ease((F.t - F.lie) / FALL_UP);
    F.f = ease(down) * (1 - up); F.a = FALL_A * down * down * (1 - up); F.c = up > 0 ? 1 : F.f; F.h = .10 * F.a / FALL_A;
    this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 5.5 * dt);
    const yaw = F.yaw * down * (1 - up); this.h += yaw - (F.y0 || 0); F.y0 = yaw;   // terpelintir saat jatuh, lurus lagi saat bangkit
    this.leanA *= Math.exp(-dt * 8); this.spin *= Math.exp(-dt * 1.3);
    this.steer += ((up > 0 ? 0 : .35) * down - this.steer) * Math.min(1, dt * 6);
    this.crankW *= Math.exp(-dt * 5);
    this.x += Math.cos(this.h) * this.v * dt; this.z += -Math.sin(this.h) * this.v * dt;
    this.collide(colliders, radius);
    const wheelW = this.spin * (1 - up);
    if (F.t > F.lie + FALL_UP + .12) { this.falling = false; this.fall = null; this.v = 0; this.steer = 0; this.inv = 1.5; }
    return { wheelW, frontW: wheelW, crankW: this.crankW, yawRate: 0 };
  }

  // turun dari sepeda / naik lagi
  toggleWalk() {
    if (this.walk) { this.walk = false; this.hold = 0; } else { this.off = !this.off; this.offNew = true; }
  }
  startWalk(auto) { this.walk = true; this.auto = auto; this.off = false; this.walkT = 0; }

  hop(power = 1) {
    if (this.air || this.prep > 0 || this.walk) return false;
    this.prep = PREP; this.power = power; this.hops++;
    return true;
  }

  get hopping() { return this.air || this.prep > 0; }

  /* ---------- polisi tidur ---------- */
  // gy, gp = tinggi dan kemiringan tanah di bawah kedua roda; sure = tidak bisa oleng/jatuh karenanya (teman)
  ground(dt, bumps) {
    this.bumped = 0; this.overBump = false; this.gy = this.gp = 0;
    this.wt2 = (this.wt2 || 0) + dt; this.wob *= Math.exp(-dt * 2.2); if (this.wob < .01) this.wob = 0;
    const wb = this.bike.wheelbase, cx = Math.cos(this.h), cz = -Math.sin(this.h);
    for (const b of bumps || []) {
      const dx = this.x - b.x, dz = this.z - b.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const s = dx * b.ux + dz * b.uz, t = dz * b.ux - dx * b.uz, k = cx * b.ux + cz * b.uz;
      const ok = Math.abs(t) < b.hw && Math.abs(s) < (b.table ? TABLE_L + 1.2 : 1.6);
      const sf = s + k * wb / 2, sr = s - k * wb / 2, p = this.near === b && ok ? this.nearS : null;
      if (ok) {
        const f = bumpH(sf, b), r = bumpH(sr, b);
        this.gy = Math.max(0, (f + r) / 2 - this.y); this.gp = this.y > .05 ? 0 : Math.atan2(f - r, wb);
        if (p && b.table) {                                                        // landai: hanya terasa sedikit di kaki tanjakan
          if (Math.abs(p[0]) >= TABLE_L && Math.abs(sf) < TABLE_L && this.y < .05 && !this.falling) this.bumped = Math.min(.4, Math.abs(this.v) / 25);
        } else if (p) {
          if (p[1] * s < 0 || (p[1] !== 0 && s === 0)) this.overBump = true;
          const front = p[0] * sf < 0 && this.wp < .2, rear = p[2] * sr < 0;
          if ((front || rear) && this.y < .05 && !this.falling) {
            const v = Math.abs(this.v); this.bumped = Math.min(1, v / 8);
            if (front && !this.sure && !this.walk) {
              if (v > BUMP_FALL_V) { if (this.crash(v * .45)) return; }
              if (v > WOB_V) { this.wob = Math.min(1, .45 + (v - WOB_V) / 4); this.v *= .9; }
            }
          }
        }
        this.near = b; this.nearS = [sf, s, sr];
      } else if (this.near === b) this.near = null;
    }
    { const f = deckAt(this.x + cx * wb / 2, this.z + cz * wb / 2), r = deckAt(this.x - cx * wb / 2, this.z - cz * wb / 2); this.deck = (f + r) / 2; this.climb = Math.atan2(f - r, wb); if (f || r) { this.gy += this.deck; if (this.y < .05) this.gp += Math.atan2(f - r, wb); } }      // lantai jembatan yang melengkung
    if (bumps?.plates) {      // lantai pelataran yang lebih tinggi dari jalan
      const f = plateAt(bumps.plates, this.x + cx * wb / 2, this.z + cz * wb / 2), r = f || this.plate ? plateAt(bumps.plates, this.x - cx * wb / 2, this.z - cz * wb / 2) : 0, h = (f + r) / 2;
      if (f || r) { this.gy += h; if (this.y < .05) this.gp += Math.atan2(f - r, wb); }
      if (this.y < .05 && !this.falling && (f > .09) !== !!this.kerb) this.bumped = Math.max(this.bumped, Math.min(.5, Math.abs(this.v) / 12)); this.kerb = f > .09; this.plate = h;
    }
  }

  // y = tinggi roda terendah, pitch = hidung naik, stand = pengendara berdiri di pedal, dip = lutut menekuk saat mendarat
  stepHop(dt, wheelie = false) {
    this.inv = Math.max(0, this.inv - dt);
    this.landed = 0;
    if (this.prep > 0 && (this.prep -= dt) <= 0) {
      this.prep = 0; this.air = true; this.vy = (2.5 + Math.min(.6, Math.abs(this.v) * .07)) * this.power;
    }
    if (this.air) {
      this.y += this.vy * dt - .5 * G * dt * dt; this.vy -= G * dt;
      if (this.y <= 0) { this.landed = Math.min(1, -this.vy / 3); this.y = 0; this.vy = 0; this.air = false; this.dip = this.landed; }
    }
    const pt = this.prep > 0 ? .10 : this.air ? Math.max(-.05, this.vy * .085) : 0;
    this.pitch += (pt - this.pitch) * Math.min(1, dt * 14);
    this.stand += ((this.hopping ? 1 : 0) - this.stand) * Math.min(1, dt * (this.hopping ? 16 : 5));
    this.dip *= Math.exp(-dt * 7);
    // wheelie: selama ditahan dan sepeda melaju, ban depan tetap terangkat dengan goyangan kecil mencari imbang
    this.wt = (this.wt || 0) + dt;
    const go = wheelie ? Math.max(0, Math.min(1, (this.v - .4) / 1.2)) : 0, was = this.wp;
    const t = go * (WHEELIE + .035 * Math.sin(this.wt * 2.3) + .02 * Math.sin(this.wt * 5.1));
    this.wp += (t - this.wp) * Math.min(1, dt * (t > this.wp ? 5 : 6.5));
    if (was >= .07 && this.wp < .07 && !this.air) this.landed = Math.max(this.landed, .4);
  }

  // titik tengah sepeda naik sedikit saat hidung terangkat supaya roda yang lain tetap menyentuh tanah
  get tilt() { return this.pitch + this.wp + this.gp; }
  get lift() { const a = Math.abs(this.pitch + this.wp), b = this.bike; return this.y + Math.sin(a) * b.wheelbase / 2 + b.wheelR * (1 - Math.cos(a)) + this.gy; }

  // putar engkol pelan ke posisi pedal rata (dipakai saat melayang)
  levelCrank() {
    const d = this.bike.crankLevel - this.bike.crankA, e = d - Math.round(d / Math.PI) * Math.PI;
    return Math.max(-9, Math.min(9, e * 14));
  }

  step(dt, inp, colliders, radius) {
    const b = this.bike, rw = b.wheelR, ratio = b.ratio;
    const wheelW = this.v / rw;
    const lockedCrank = wheelW / ratio;
    this.ground(dt, colliders.bumps);
    const tapK = this.tapPower(dt);
    if (this.falling) { this.tapN = 0; this.stepRush(dt, 0); return this.stepFall(dt, colliders, radius); }
    const rushing = tapK > 0 && !inp.brake && !this.walk && !this.off;
    if (rushing) inp = { ...inp, pedal: true };                               // di antara dua ketukan kaki tetap mengayuh
    this.pedalling = !!inp.pedal;
    this.stepRush(dt, this.walk || inp.wheelie ? 0 : rushing ? tapK : inp.sprint && inp.pedal && this.v > 1 ? .75 : 0);
    if (this.off) { if (!inp.pedal) this.offNew = false;   // kayuh yang masih tertahan sejak tombol ditekan tidak membatalkan
      if (inp.pedal && !this.offNew) this.off = false; else { inp = { ...inp, pedal: false, brake: true, wheelie: false }; if (this.v <= .02 && !this.hopping) this.startWalk(false); } }
    // rem yang tetap ditahan setelah berhenti = turun lalu menuntun mundur; kayuh = naik lagi
    if (inp.brake && !inp.pedal && this.v <= .02 && !this.hopping) { this.hold += dt; if (this.hold > .3 && !this.walk) this.startWalk(true); } else this.hold = 0;
    if (inp.pedal && this.walk && this.auto && this.v > -.1) this.walk = false;
    this.stepHop(dt, inp.wheelie && !this.walk);
    if (this.walk) return this.stepWalk(dt, inp, colliders, radius);
    let F = 0;
    if (this.hopping) this.crankW = this.levelCrank();
    else if (inp.pedal) {
      const Pmax = Math.max(inp.sprint ? 420 : 190, rushing ? 190 + 390 * tapK : 0), Tmax = Math.max(inp.sprint ? 75 : 48, rushing ? 48 + 47 * tapK : 0);
      const spin = Math.max(0, Math.min(1, (14.5 - lockedCrank) / 3));
      F = Math.min(Tmax * ratio / rw, Pmax / Math.max(this.v, .6)) * spin;
      this.crankW = lockedCrank;
    } else if (inp.backpedal) {
      this.crankW += (-3 - this.crankW) * Math.min(1, dt * 6);
    } else {
      this.crankW *= Math.exp(-dt * 4);
      if (Math.abs(this.crankW) < .05) this.crankW = 0;
    }
    const roll = this.v > .01 && !this.air ? .0065 * this.mass * G : 0;
    const aero = .5 * 1.2 * .5 * this.v * this.v;
    const brake = inp.brake && !this.air ? 620 : 0;
    // tanjakan dan turunan jembatan; 60% dari berat sebenarnya supaya masih enak dikayuh. Sepeda yang berhenti tidak menggelinding sendiri
    const hill = this.climb && !this.air && (this.v > .05 || inp.pedal) ? .6 * this.mass * G * Math.sin(this.climb) : 0;
    this.v += (F - roll - aero - brake - hill) / this.mass * dt;
    if (this.v < 0) this.v = 0;

    // kemudi: sudut maks mengecil saat cepat
    const vmaxSteer = .09 + .45 / (1 + (this.v / 2.4) ** 2);
    const target = inp.steer * vmaxSteer + this.wob * .13 * Math.sin(this.wt2 * 17);   // oleng setelah menghantam polisi tidur
    this.steer += (target - this.steer) * Math.min(1, dt * 4.5);
    const yawRate = this.v * Math.tan(this.steer) / b.wheelbase * (this.air ? .35 : 1 - .5 * Math.min(1, this.wp / .4));
    this.h += yawRate * dt;
    const leanT = -Math.atan(this.v * yawRate / G);
    this.leanA += (leanT - this.leanA) * Math.min(1, dt * 5);

    this.x += Math.cos(this.h) * this.v * dt;
    this.z += -Math.sin(this.h) * this.v * dt;
    this.collide(colliders, radius);
    this.hit = Math.max(0, this.hit - dt);
    return { wheelW: this.v / rw, frontW: this.v / rw, crankW: this.crankW, yawRate };
  }

  // letakkan model sepeda sesuai posisi, tinggi lompatan dan kemiringan
  pose(footDown = 0) {
    const { root, lean } = this.bike;
    const F = this.fall;
    root.position.set(this.x, ROAD_Y + this.lift + (F ? F.h : 0), this.z); root.rotation.y = this.h;
    lean.rotation.x = this.leanA + this.sway * (F ? 1 - F.f : 1) + this.wob * .16 * Math.sin((this.wt2 || 0) * 15) - .11 * footDown * (F ? 1 - F.f : 1) + (F ? F.a : 0); lean.rotation.z = this.tilt;
  }

  stepWalk(dt, inp, colliders, radius) {
    this.walkT += dt;
    const b = this.bike, vt = this.walkT < .45 ? 0 : inp.pedal ? (this.auto ? 0 : inp.sprint ? WALK_FAST : WALK_F) : inp.brake ? -WALK : 0;   // sempat turun dulu baru melangkah
    this.v += Math.max(-dt * 2.4, Math.min(dt * 2.4, vt - this.v));
    this.steer += (inp.steer * .42 - this.steer) * Math.min(1, dt * 4);
    const yawRate = this.v * Math.tan(this.steer) / b.wheelbase;
    this.h += yawRate * dt;
    this.leanA += -this.leanA * Math.min(1, dt * 5);
    this.x += Math.cos(this.h) * this.v * dt; this.z += -Math.sin(this.h) * this.v * dt;
    this.collide(colliders, radius);
    this.hit = 0;
    const wheelW = this.v / b.wheelR;
    this.crankW = Math.min(0, wheelW / b.ratio);       // roda mundur ikut memutar engkol; maju = freehub berbunyi
    return { wheelW, frontW: wheelW, crankW: this.crankW, yawRate };
  }

  collide(colliders, radius) {
    const r = .45;
    let pushed = false, bang = 0;
    const vx = Math.cos(this.h) * this.v, vz = -Math.sin(this.h) * this.v;
    const hit = (nx, nz) => { pushed = true; bang = Math.max(bang, -(vx * nx + vz * nz)); };
    for (let it = 0; it < 2; it++) {
      for (const c of colliders.near(this.x, this.z)) {
        if (c.circle) {
          const [cx, cz, cr] = c.circle, dx = this.x - cx, dz = this.z - cz, d = Math.hypot(dx, dz), m = r + cr;
          if (d < m && d > 1e-6) { this.x = cx + dx / d * m; this.z = cz + dz / d * m; hit(dx / d, dz / d); }
          continue;
        }
        const p = c.poly, n = p.length / 2;
        let inside = false, best = 1e9, bx = 0, bz = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
          if ((zi > this.z) !== (zj > this.z) && this.x < (xj - xi) * (this.z - zi) / (zj - zi) + xi) inside = !inside;
          const dx = xj - xi, dz = zj - zi, L = dx * dx + dz * dz;
          const t = L ? Math.max(0, Math.min(1, ((this.x - xi) * dx + (this.z - zi) * dz) / L)) : 0;
          const qx = xi + t * dx, qz = zi + t * dz, d = Math.hypot(this.x - qx, this.z - qz);
          if (d < best) { best = d; bx = qx; bz = qz; }
        }
        if (inside || best < r) {
          let nx = this.x - bx, nz = this.z - bz; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
          if (inside) { nx = -nx; nz = -nz; }
          this.x = bx + nx * r; this.z = bz + nz * r; hit(nx, nz);
        }
      }
    }
    const back = colliders.limit(this.x, this.z);
    if (back) { this.x = back[0]; this.z = back[1]; pushed = true; }
    if (bang > FALL_V && this.crash(-.3 * bang)) return;
    if (pushed) {
      if (this.v > 2.5 && this.hit <= 0) this.hit = .6;
      this.v *= .9;
    }
  }
}
