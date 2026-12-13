// vibes: not physics, just feeling. sand that dances to the song
// kick = boom (sand blasts out), every few kicks = new shape, bass = breathing,
// hats = shimmer, louder parts = busier shapes, drops = big explosion

import { Sand } from './sand.js';
import { Beat } from './beat.js';

const PI = Math.PI, TAU = 2 * PI;
const TYPES = ['plate', 'rings', 'flower', 'spiral', 'hex'];
const rnd = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => Math.floor(rnd(a, b + 1));

// a shape = some lines where sand wants to sit (where z = 0)
function newShape(type, busy) {
  const hi = 2 + Math.round(busy * 9); // louder = more lines
  const k = rint(2, Math.max(3, hi)), j = rint(1, Math.max(2, hi));
  return { type, k, j: type === 'plate' && j === k ? j + 1 : j, s: Math.random() < 0.5 ? 1 : -1 };
}

// z and its slope at (u, v), centered coords
function field(sh, u, v, out) {
  const { type, k, j, s } = sh;
  let z, gu, gv;
  if (type === 'plate') {
    const a = k * PI, b = j * PI;
    const cau = Math.cos(a * u), sau = Math.sin(a * u), cbv = Math.cos(b * v), sbv = Math.sin(b * v);
    const cbu = Math.cos(b * u), sbu = Math.sin(b * u), cav = Math.cos(a * v), sav = Math.sin(a * v);
    z = cau * cbv + s * cbu * cav;
    gu = -a * sau * cbv - s * b * sbu * cav;
    gv = -b * cau * sbv - s * a * cbu * sav;
  } else if (type === 'hex') {
    const a = k * TAU * 0.8;
    z = 0; gu = 0; gv = 0;
    for (let i = 0; i < 3; i++) {
      const ang = (i * TAU) / 3 + j * 0.2, ex = Math.cos(ang), ey = Math.sin(ang);
      const p = a * (ex * u + ey * v);
      z += Math.cos(p);
      gu -= a * ex * Math.sin(p);
      gv -= a * ey * Math.sin(p);
    }
    z -= 0.5 * s;
  } else {
    // polar ones
    const r = Math.sqrt(u * u + v * v) + 1e-6, th = Math.atan2(v, u);
    const a = k * TAU * 0.9;
    let dr, dth;
    if (type === 'rings') {
      z = Math.cos(a * r) + 0.15 * s; dr = -a * Math.sin(a * r); dth = 0;
    } else if (type === 'flower') {
      const cr = Math.cos(a * r), cj = Math.cos(j * th + 1);
      z = cr * cj + 0.2 * s; dr = -a * Math.sin(a * r) * cj; dth = -j * cr * Math.sin(j * th + 1);
    } else {
      // spiral
      const p = a * r + s * j * th;
      z = Math.cos(p); dr = -a * Math.sin(p); dth = -s * j * Math.sin(p);
    }
    gu = (dr * u) / r - (dth * v) / (r * r);
    gv = (dr * v) / r + (dth * u) / (r * r);
  }
  out[0] = z; out[1] = gu; out[2] = gv;
}

export class Vibes {
  constructor(n) {
    this.sand = new Sand(n);
    this.VX = new Float32Array(n);
    this.VY = new Float32Array(n);
    this.beat = new Beat();
    this.a = newShape('rings', 0.3);
    this.b = this.a;
    this.mix = 1; // 0 = shape a, 1 = shape b
    this.rot = 0; this.dir = 1;
    this.zoom = 1;
    this.t = 0;
    this.sinceChange = 0; this.kicksSince = 0;
    this.eS = 0; this.eL = 0; this.ePeak = 1e-4; this.armed = false;
    this.hiPeak = 1e-6; this.high = 0;
    this.boom = null; // {x, y, power} waiting to be applied
    this.drops = 0;
  }

  resize(n) {
    this.sand.resize(n);
    const vx = new Float32Array(n), vy = new Float32Array(n);
    vx.set(this.VX.subarray(0, Math.min(n, this.VX.length)));
    vy.set(this.VY.subarray(0, Math.min(n, this.VY.length)));
    this.VX = vx; this.VY = vy;
  }

  morphTo(sh) { this.a = this.mix < 0.5 ? this.a : this.b; this.b = sh; this.mix = 0; this.sinceChange = 0; this.kicksSince = 0; }

  pickShape(P) {
    const pool = P.vShapes === 'all' ? TYPES : [P.vShapes];
    let type = pool[rint(0, pool.length - 1)];
    if (pool.length > 1 && type === this.b.type && Math.random() < 0.6) type = pool[rint(0, pool.length - 1)];
    return newShape(type, this.busy());
  }

  busy() { return Math.min(1, this.eS / this.ePeak); }

  // once per frame: what the song feels like right now. feel = { rms, bass, high, t }
  hear(feel, dt, P) {
    const { rms, bass, high, t } = feel;
    this.t = t;
    const b = this.beat.push(bass, t, dt, P.kickSens);

    // loudness, fast and slow, to find drops
    this.eS += (rms - this.eS) * (1 - Math.exp(-dt / 0.4));
    this.eL += (rms - this.eL) * (1 - Math.exp(-dt / 6));
    this.ePeak = Math.max(this.eS, this.ePeak * Math.exp(-dt / 20), 1e-4);
    const ratio = this.eS / (this.eL + 1e-6);
    if (ratio < 0.65) this.armed = true;
    const drop = this.armed && ratio > 1.35 && this.eS > this.ePeak * 0.4;

    this.hiPeak = Math.max(high, this.hiPeak * Math.exp(-dt / 5), 1e-6);
    this.high += (high / this.hiPeak - this.high) * 0.5;

    this.sinceChange += dt;
    if (b.kick) {
      this.kicksSince++;
      const mid = Math.random() < 0.6;
      this.boom = { x: mid ? 0.5 : rnd(0.2, 0.8), y: mid ? 0.5 : rnd(0.2, 0.8), power: P.vBoom };
    }
    if (drop) {
      this.armed = false;
      this.drops++;
      this.dir *= -1;
      this.boom = { x: 0.5, y: 0.5, power: P.vBoom * 3 };
      this.morphTo(this.pickShape(P));
    } else if (P.vEvery > 0 && this.kicksSince >= P.vEvery) {
      this.morphTo(this.pickShape(P));
    } else if (this.sinceChange > (b.bpm ? 16 : 3 + 5 * (1 - this.busy()))) {
      // no kicks (voice, ambient, silence): change on a timer so it never gets stuck
      this.morphTo(this.pickShape(P));
    }

    // bass = breathing, louder = spins faster
    this.zoom = 1 + 0.12 * b.bass * (rms > 1e-4 ? 1 : 0) + 0.08 * b.pulse;
    this.rot += this.dir * P.vSpin * dt * (0.15 + 1.2 * this.busy());
  }

  // physics, can run several times per frame
  step(dt, P) {
    const { X, Y, V, count } = this.sand;
    const { VX, VY } = this;
    const f = dt * 60; // tuned at 60 fps
    this.mix = Math.min(1, this.mix + dt / Math.max(0.05, P.vMorph));
    const m = this.mix * this.mix * (3 - 2 * this.mix);
    const cr = Math.cos(this.rot), sr = Math.sin(this.rot), zm = this.zoom;
    const glue = 0.12 * P.vGlue * f, damp = Math.pow(0.86, f);
    const jit = (0.0004 + P.vShimmer * this.high * 0.0025) * Math.sqrt(f);
    const boom = this.boom; this.boom = null;
    const A = [0, 0, 0], B = [0, 0, 0];
    const two = m < 1;

    for (let i = 0; i < count; i++) {
      let x = X[i], y = Y[i];
      // into the shape's space: centered, turned, zoomed
      const dx = x - 0.5, dy = y - 0.5;
      const u = (cr * dx + sr * dy) / zm, v = (-sr * dx + cr * dy) / zm;
      field(this.b, u, v, B);
      let z = B[0], gu = B[1], gv = B[2];
      if (two) {
        field(this.a, u, v, A);
        z = A[0] + (z - A[0]) * m; gu = A[1] + (gu - A[1]) * m; gv = A[2] + (gv - A[2]) * m;
      }
      // back to screen space
      const gx = (cr * gu - sr * gv) / zm, gy = (sr * gu + cr * gv) / zm;
      const g2 = gx * gx + gy * gy + 1;
      // slide toward the nearest line (z = 0)
      let px = (-z * gx) / g2, py = (-z * gy) / g2;
      const pl = Math.hypot(px, py);
      if (pl > 0.03) { px *= 0.03 / pl; py *= 0.03 / pl; }
      let vx = VX[i] * damp + px * glue + (Math.random() - 0.5) * jit;
      let vy = VY[i] * damp + py * glue + (Math.random() - 0.5) * jit;
      if (boom) {
        const bx = x - boom.x, by = y - boom.y, r = Math.hypot(bx, by) + 1e-3;
        const p = boom.power * 0.012 * (0.35 + Math.exp(-r * 3)) * rnd(0.6, 1.4);
        vx += (bx / r) * p; vy += (by / r) * p;
      }
      x += vx * f; y += vy * f;
      if (x < 0) { x = -x; vx = -vx; } else if (x > 1) { x = 2 - x; vx = -vx; }
      if (y < 0) { y = -y; vy = -vy; } else if (y > 1) { y = 2 - y; vy = -vy; }
      X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy;
      V[i] = 0; // never hidden as a stray
    }
  }

  key() { const s = this.b; return `${s.type}${s.k}x${s.j}${s.s > 0 ? 'p' : 'm'}`; }
  label() { const s = this.b; return `${s.type} ${s.k}·${s.j}${this.drops ? `  drops ${this.drops}` : ''}`; }
}

// the sound right before time t, from a whole decoded song (for video): same kind of numbers as live
export function feeler(mono, rate) {
  const W = 1024, warm = 512;
  const lp = 1 - Math.exp((-TAU * 150) / rate); // ~150 hz lowpass
  return (t) => {
    const end = Math.round(t * rate);
    let l1 = 0, l2 = 0, prev = 0, bass = 0, high = 0, rms = 0;
    for (let i = end - W - warm; i < end; i++) {
      const s = mono[i] || 0;
      l1 += (s - l1) * lp; l2 += (l1 - l2) * lp;
      const d = s - prev; prev = s;
      if (i >= end - W) { bass += l2 * l2; high += d * d; rms += s * s; }
    }
    return { t, rms: Math.sqrt(rms / W), bass: bass / W, high: Math.sqrt(high / W) };
  };
}
