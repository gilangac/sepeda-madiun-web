// Fisika sepeda sederhana: tenaga kayuh dibatasi torsi & kadens, hambatan gulir + udara,
// model sepeda kinematik untuk belok, dan miring sesuai gaya sentrifugal.
const G = 9.81;

export class Ride {
  constructor({ x, z, h }, bike) {
    this.x = x; this.z = z; this.h = h;
    this.v = 0; this.steer = 0; this.leanA = 0;
    this.crankW = 0; this.mass = 75 + 11;
    this.bike = bike;
    this.hit = 0;
  }

  step(dt, inp, colliders, radius) {
    const b = this.bike, rw = b.wheelR, ratio = b.ratio;
    const wheelW = this.v / rw;
    const lockedCrank = wheelW / ratio;
    let F = 0;
    if (inp.pedal) {
      const Pmax = inp.sprint ? 420 : 190, Tmax = inp.sprint ? 75 : 48;
      const spin = Math.max(0, Math.min(1, (14.5 - lockedCrank) / 3));
      F = Math.min(Tmax * ratio / rw, Pmax / Math.max(this.v, .6)) * spin;
      this.crankW = lockedCrank;
    } else if (inp.backpedal) {
      this.crankW += (-3 - this.crankW) * Math.min(1, dt * 6);
    } else {
      this.crankW *= Math.exp(-dt * 4);
      if (Math.abs(this.crankW) < .05) this.crankW = 0;
    }
    const roll = this.v > .01 ? .0065 * this.mass * G : 0;
    const aero = .5 * 1.2 * .5 * this.v * this.v;
    const brake = inp.brake ? 620 : 0;
    this.v += (F - roll - aero - brake) / this.mass * dt;
    if (this.v < 0) this.v = 0;

    // kemudi: sudut maks mengecil saat cepat
    const vmaxSteer = .09 + .45 / (1 + (this.v / 2.4) ** 2);
    const target = inp.steer * vmaxSteer;
    this.steer += (target - this.steer) * Math.min(1, dt * 4.5);
    const yawRate = this.v * Math.tan(this.steer) / b.wheelbase;
    this.h += yawRate * dt;
    const leanT = -Math.atan(this.v * yawRate / G);
    this.leanA += (leanT - this.leanA) * Math.min(1, dt * 5);

    this.x += Math.cos(this.h) * this.v * dt;
    this.z += -Math.sin(this.h) * this.v * dt;
    this.collide(colliders, radius);
    this.hit = Math.max(0, this.hit - dt);
    return { wheelW: this.v / rw, frontW: this.v / rw, crankW: this.crankW, yawRate };
  }

  collide(colliders, radius) {
    const r = .45;
    let pushed = false;
    for (let it = 0; it < 2; it++) {
      for (const c of colliders.near(this.x, this.z)) {
        if (c.circle) {
          const [cx, cz, cr] = c.circle, dx = this.x - cx, dz = this.z - cz, d = Math.hypot(dx, dz), m = r + cr;
          if (d < m && d > 1e-6) { this.x = cx + dx / d * m; this.z = cz + dz / d * m; pushed = true; }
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
          this.x = bx + nx * r; this.z = bz + nz * r; pushed = true;
        }
      }
    }
    const d = Math.hypot(this.x, this.z), lim = radius - 4;
    if (d > lim) { this.x *= lim / d; this.z *= lim / d; pushed = true; }
    if (pushed) {
      if (this.v > 2.5 && this.hit <= 0) this.hit = .6;
      this.v *= .9;
    }
  }
}
