// chladni plate sim (square plate)
// each note = a mode (n, m): z = cos(n pi x) cos(m pi y) +/- cos(m pi x) cos(n pi y)
// grains shake where the plate moves and end up on the lines where it doesnt

const N = 4096;
const COS = new Float32Array(N);
const SIN = new Float32Array(N);
for (let i = 0; i < N; i++) {
  COS[i] = Math.cos((2 * Math.PI * i) / N);
  SIN[i] = Math.sin((2 * Math.PI * i) / N);
}
// lookup table so its faster than calling cos all the time
const idx = (k, x) => { let p = k * x * 0.5; p -= Math.floor(p); return (p * N) | 0; };

export function modeList(maxN = 16) {
  const l = [];
  for (let n = 1; n <= maxN; n++)
    for (let m = n + 1; m <= maxN; m++) l.push({ n, m, e: n * n + m * m });
  return l.sort((a, b) => a.e - b.e);
}

// notes in, plate patterns out (blends between them)
export class ModeMixer {
  constructor() {
    this.map = new Map();
    this.list = modeList(16);
  }

  pick(hz, base, family) {
    const e = hz / base;
    let best = this.list[0], bd = Infinity;
    for (const md of this.list) {
      const d = Math.abs(Math.log(md.e / e));
      if (d < bd) { bd = d; best = md; }
    }
    const s = family === '+' ? 1 : family === '-' ? -1 : (best.n + best.m) % 2 ? -1 : 1;
    return { n: best.n, m: best.m, s, key: `${best.n}-${best.m}${s > 0 ? '+' : '-'}` };
  }

  update(peaks, P) {
    if (!peaks.length) return; // silence = keep the last pattern
    const top = peaks[0].amp;
    const tgt = new Map();
    for (const p of peaks) {
      const md = this.pick(p.hz, P.base, P.family);
      const w = p.amp / top;
      if (tgt.has(md.key)) tgt.get(md.key).t += w;
      else tgt.set(md.key, { ...md, t: w });
    }
    for (const [k, e] of tgt) if (!this.map.has(k)) this.map.set(k, { ...e, w: 0 });
    for (const [k, e] of this.map) {
      const t = tgt.get(k)?.t || 0;
      e.w += (t - e.w) * P.morph;
      if (t === 0 && e.w < 0.01) this.map.delete(k);
    }
  }

  active(k) {
    const arr = [...this.map.values()].sort((a, b) => b.w - a.w).slice(0, k);
    const sum = arr.reduce((a, e) => a + e.w, 0) || 1;
    return arr.map((e) => ({ n: e.n, m: e.m, s: e.s, key: e.key, w: e.w / sum }));
  }

  dominant() {
    let best = null;
    for (const e of this.map.values()) if (!best || e.w > best.w) best = e;
    return best;
  }

  clear() { this.map.clear(); }
}

export class Sand {
  constructor(n) {
    this.count = 0;
    this.resize(n);
  }

  resize(n) {
    const X = new Float32Array(n), Y = new Float32Array(n), R = new Float32Array(n);
    const SH = new Uint8Array(n), V = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (i < this.count) {
        X[i] = this.X[i]; Y[i] = this.Y[i]; R[i] = this.R[i]; SH[i] = this.SH[i]; V[i] = this.V[i];
      } else {
        X[i] = Math.random(); Y[i] = Math.random();
        R[i] = 0.55 + Math.random() ** 2 * 0.95; // mostly small grains, a few big ones
        SH[i] = (Math.random() * 6) | 0;
      }
    }
    Object.assign(this, { X, Y, R, SH, V, count: n });
  }

  scatter() {
    for (let i = 0; i < this.count; i++) { this.X[i] = Math.random(); this.Y[i] = Math.random(); }
  }

  // hit = kick, shakes everything (even grains sitting on the lines) then they settle back
  step(modes, drive, P, hit = 0) {
    const { X, Y, V, count } = this;
    const M = modes.length;
    if (!M) return;
    const sh = P.shake * drive, pl = P.pull * drive, move = drive > 0.001 || hit > 0.001;
    for (let i = 0; i < count; i++) {
      let x = X[i], y = Y[i], v = 0, gx = 0, gy = 0;
      for (let k = 0; k < M; k++) {
        const { n, m, s, w } = modes[k];
        const a = idx(n, x), b = idx(m, y), c = idx(m, x), d = idx(n, y);
        const cnx = COS[a], cmy = COS[b], cmx = COS[c], cny = COS[d];
        const z = cnx * cmy + s * cmx * cny;
        const dzx = -n * SIN[a] * cmy - s * m * SIN[c] * cny;
        const dzy = -m * cnx * SIN[b] - s * n * cmx * SIN[d];
        v += w * z * z;
        gx += w * 2 * z * dzx;
        gy += w * 2 * z * dzy;
      }
      V[i] = v;
      if (!move) continue;
      const j = sh * (Math.sqrt(v) + P.body) + P.shake * hit * (0.6 + Math.sqrt(v));
      const gl = Math.abs(gx) + Math.abs(gy) + 1;
      x += (Math.random() - 0.5) * j - (pl * gx) / gl;
      y += (Math.random() - 0.5) * j - (pl * gy) / gl;
      if (x < 0) x = -x; else if (x > 1) x = 2 - x;
      if (y < 0) y = -y; else if (y > 1) y = 2 - y;
      X[i] = x; Y[i] = y;
    }
  }
}
