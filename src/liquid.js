// liquid in a round dish (faraday waves)
// the surface moves at half the note frequency, ripple size comes from water physics
// each note = a few waves crossing at angles -> squares, hexagons, stars etc

const MAXN = 6;
const NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const midi = (hz) => Math.round(69 + 12 * Math.log2(hz / 440));
export const noteName = (hz) => { const m = midi(hz); return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); };
// each note name gets its own number of petals (same note in any octave = same petals)
const petals = (hz) => ((((midi(hz) % 12) + 12) % 12) % 8) + 3;

// same math as field() in the shader, for svg export
export function fieldAt(W, x, y) {
  const r = Math.hypot(x, y);
  let h = 0;
  for (const w of W) {
    let s = 0;
    if (w.dirs === 0) {
      const X = w.k * r, m = w.sym;
      const env = Math.min(1, Math.sqrt((1 + (m + 1) * 0.35) / (1 + X * 0.35)));
      const t = Math.min(1, Math.max(0, X / (m * 0.9 + 1)));
      const ring = env * t * t * (3 - 2 * t) * Math.cos(X - m * 1.5708 - 0.7854) * Math.cos(m * Math.atan2(y, x) + w.rot);
      let star = 0;
      for (let j = 0; j < m; j++) {
        const th = w.rot + (j * 2 * Math.PI) / m;
        star += Math.cos(w.k * (Math.cos(th) * x + Math.sin(th) * y));
      }
      s = 0.5 * ring + (0.5 * star) / m;
    } else {
      for (let d = 0; d < w.dirs; d++) {
        const th = w.rot + (d * Math.PI) / w.dirs;
        s += Math.cos(w.k * (Math.cos(th) * x + Math.sin(th) * y));
      }
      s /= w.dirs;
    }
    h += s * w.amp;
  }
  const t = Math.min(1, Math.max(0, (1 - r) / 0.18));
  return h * t * t * (3 - 2 * t);
}

// wavenumber (rad/m) for water at drive freq f: w^2 = g k + (tension/density) k^3, w = pi f
function waveK(f) {
  const w2 = (Math.PI * f) ** 2, g = 9.81, s = 7.3e-5;
  let k = Math.cbrt(w2 / s);
  for (let i = 0; i < 6; i++) k -= (g * k + s * k ** 3 - w2) / (g + 3 * s * k * k);
  return k;
}

const DIRS = { mandala: 0, stripes: 1, squares: 2, hexagons: 3, eight: 4, twelve: 6 };
const dirsFor = (P) => {
  if (P.pattern in DIRS) return DIRS[P.pattern];
  return P.visc < 0.35 ? 2 : P.visc < 0.7 ? 3 : 6;
};

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform int uN;
uniform vec4 uW[${MAXN}]; // k, amp, dirs (0 = mandala), rotation
uniform float uM[${MAXN}]; // petals for mandala
uniform vec3 uFg, uBg;
uniform int uLook;
uniform float uHeight, uLevels, uLine, uClear;
out vec4 o;

float field(vec2 p) {
  float h = 0.0;
  float r = length(p);
  for (int i = 0; i < ${MAXN}; i++) {
    if (i >= uN) break;
    vec4 w = uW[i];
    int nd = int(w.z);
    float s = 0.0;
    if (nd == 0) {
      // round dish mode: rings x petals
      float m = uM[i], x = w.x * r;
      float env = min(1.0, sqrt((1.0 + (m + 1.0) * 0.35) / (1.0 + x * 0.35)));
      float taper = smoothstep(0.0, m * 0.9 + 1.0, x);
      float ring = env * taper * cos(x - m * 1.5708 - 0.7854) * cos(m * atan(p.y, p.x) + w.w);
      // plus m waves coming from all around the dish -> m-fold star
      float star = 0.0;
      for (int j = 0; j < 16; j++) {
        if (float(j) >= m) break;
        float th = w.w + float(j) * 6.2831853 / m;
        star += cos(w.x * dot(vec2(cos(th), sin(th)), p));
      }
      s = 0.5 * ring + 0.5 * star / m;
    } else {
      for (int j = 0; j < 6; j++) {
        if (j >= nd) break;
        float th = w.w + float(j) * 3.14159265 / float(nd);
        s += cos(w.x * dot(vec2(cos(th), sin(th)), p));
      }
      s /= float(nd);
    }
    h += s * w.y;
  }
  return h * smoothstep(1.0, 0.82, r); // waves die down near the rim
}

void main() {
  vec2 p = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  p.y = -p.y;
  float r = length(p);
  float kr = 1.0;
  for (int i = 0; i < ${MAXN}; i++) { if (i >= uN) break; kr = max(kr, uW[i].x); }

  float e = 0.22 / kr;
  float h = field(p);
  float hx1 = field(p + vec2(e, 0.0)), hx0 = field(p - vec2(e, 0.0));
  float hy1 = field(p + vec2(0.0, e)), hy0 = field(p - vec2(0.0, e));
  vec2 gn = vec2(hx1 - hx0, hy1 - hy0) / (2.0 * e) / kr;
  float ln = (hx1 + hx0 + hy1 + hy0 - 4.0 * h) / (e * e) / (kr * kr);

  vec3 col;
  if (uLook == 0) { // glossy
    vec3 n = normalize(vec3(-gn * uHeight * 2.2, 1.0));
    vec3 L = normalize(vec3(-0.5, -0.6, 0.45));
    float diff = max(dot(n, L), 0.0);
    float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 60.0);
    col = mix(uBg, uFg, 0.03 + 0.75 * pow(diff, 4.0));
    col += spec * 0.9 * mix(uFg, vec3(1.0), 0.6);
    col += max(-ln * uHeight, 0.0) * 0.15 * uFg;
  } else if (uLook == 1) { // caustics
    float c = max(-ln * uHeight, 0.0);
    col = mix(uBg, uFg, clamp(pow(c, 1.6) * 1.6 + 0.08 * c, 0.0, 1.2));
  } else if (uLook == 2) { // ink lines
    float v = h * uLevels * 0.5;
    float dist = 0.5 - abs(fract(v) - 0.5);
    float fw = fwidth(v);
    float line = 1.0 - smoothstep(fw * uLine * 0.5, fw * (uLine * 0.5 + 1.0), dist);
    col = mix(uBg, uFg, line);
  } else { // relief
    col = mix(uBg, uFg, clamp(0.5 + 0.5 * h * uHeight, 0.0, 1.0));
  }

  float px = 2.0 / uRes.x;
  float rim = 1.0 - smoothstep(0.0, px * 2.5, abs(r - 1.0));
  col = mix(col, uFg, rim * 0.45);
  float inside = 1.0 - smoothstep(1.0, 1.0 + px * 2.0, r);
  vec3 outCol = mix(uBg, col, inside);
  float alpha = max(inside, max(rim, 1.0 - uClear));
  o = vec4(outCol, alpha);
}`;

// keep notes in slots so they fade in and out instead of jumping
export function trackNotes(slots, peaks, morph) {
  if (!peaks.length) return;
  const top = peaks[0].amp;
  const used = new Set();
  for (const p of peaks) {
    let s = slots.find((s) => !used.has(s) && Math.abs(Math.log(p.hz / s.hz)) < 0.06);
    if (!s) {
      s = slots.find((s) => !used.has(s) && s.amp < 0.02);
      if (s) Object.assign(s, { hz: p.hz, amp: 0 });
      else if (slots.length < MAXN) slots.push((s = { hz: p.hz, amp: 0 }));
      else continue;
    }
    used.add(s);
    s.hz += (p.hz - s.hz) * 0.3;
    s.target = p.amp / top;
  }
  for (const s of slots) {
    if (!used.has(s)) s.target = 0;
    s.amp += (s.target - s.amp) * morph;
  }
}

const LOOKS = { glossy: 0, caustics: 1, ink: 2, relief: 3 };
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

export class Liquid {
  constructor(canvas) {
    this.cv = canvas;
    const gl = (this.gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, premultipliedAlpha: false }));
    if (!gl) { this.broken = true; return; }
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const pr = (this.pr = gl.createProgram());
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(pr);
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {};
    for (const n of ['uRes', 'uN', 'uW', 'uM', 'uFg', 'uBg', 'uLook', 'uHeight', 'uLevels', 'uLine', 'uClear'])
      this.u[n] = gl.getUniformLocation(pr, n);
    this.slots = [];
    this.t = 0;
    this.level = 0;
  }

  update(peaks, drive, dt, P, frozen) {
    this.level += (Math.min(1, drive) - this.level) * 0.1;
    if (!frozen) this.t += dt;
    trackNotes(this.slots, peaks, P.morph);
  }

  // the waves right now: [{k, amp, dirs, rot}]
  waves(P, still = false) {
    const live = this.slots.filter((s) => s.amp > 0.01).sort((a, b) => b.amp - a.amp).slice(0, P.modes);
    const sum = live.reduce((a, s) => a + s.amp, 0) || 1;
    const R = P.dish / 200; // dish radius in m
    const dirs = dirsFor(P);
    return live.map((s, i) => {
      const breathe = still ? 1 : 0.65 + 0.35 * Math.cos(2 * Math.PI * P.shimmer * this.t + i * 1.3);
      return {
        k: waveK(s.hz) * R,
        amp: (s.amp / sum) * (still ? 1 : this.level * breathe),
        dirs,
        sym: petals(s.hz),
        rot: i * 0.37 + P.drift * this.t * (1 + 0.3 * i),
      };
    });
  }

  key() {
    const s = this.slots.filter((s) => s.amp > 0.3).sort((a, b) => b.amp - a.amp)[0];
    return s ? noteName(s.hz) : null;
  }

  label(P) {
    const w = this.slots.filter((s) => s.amp > 0.05).sort((a, b) => b.amp - a.amp).slice(0, P.modes);
    return w.map((s) => noteName(s.hz)).join(' ') || 'calm';
  }

  fit(css, dpr) {
    this.cv.style.width = this.cv.style.height = css + 'px';
    this.cv.width = this.cv.height = Math.min(2048, Math.round(css * dpr));
  }

  draw(P, transparent = false, still = false) {
    const { gl, u } = this;
    if (this.broken) return;
    const W = this.waves(P, still);
    const arr = new Float32Array(MAXN * 4);
    const sym = new Float32Array(MAXN);
    W.forEach((w, i) => { arr.set([w.k, w.amp, w.dirs, w.rot], i * 4); sym[i] = w.sym; });
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.uniform2f(u.uRes, this.cv.width, this.cv.height);
    gl.uniform1i(u.uN, W.length);
    gl.uniform4fv(u.uW, arr);
    gl.uniform1fv(u.uM, sym);
    gl.uniform3fv(u.uFg, rgb(P.fg));
    gl.uniform3fv(u.uBg, rgb(P.bg));
    gl.uniform1i(u.uLook, LOOKS[P.look]);
    gl.uniform1f(u.uHeight, P.height);
    gl.uniform1f(u.uLevels, P.levels);
    gl.uniform1f(u.uLine, P.line);
    gl.uniform1f(u.uClear, transparent ? 1 : 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // big render for png, copied to a normal canvas
  raster(P, S, transparent, still = false) {
    const { width } = this.cv;
    this.cv.width = this.cv.height = S;
    this.draw(P, transparent, still);
    const out = document.createElement('canvas');
    out.width = out.height = S;
    out.getContext('2d').drawImage(this.cv, 0, 0);
    this.cv.width = this.cv.height = width;
    return out;
  }

  // contour lines of the surface at its peak -> svg paths
  svg(P) {
    const W = this.waves(P, true);
    const G = 420;
    const F = new Float32Array((G + 1) ** 2);
    const ok = new Uint8Array((G + 1) ** 2);
    for (let j = 0; j <= G; j++) {
      for (let i = 0; i <= G; i++) {
        const x = (i / G) * 2 - 1, y = (j / G) * 2 - 1, r = Math.hypot(x, y);
        const k = j * (G + 1) + i;
        F[k] = fieldAt(W, x, y);
        ok[k] = r < 0.97 ? 1 : 0;
      }
    }
    const half = P.levels / 2;
    const groups = [];
    let lines = 0;
    for (let m = -Math.floor(half); m <= Math.floor(half); m++) {
      const lvl = m / half;
      if (Math.abs(lvl) >= 1) continue;
      const polys = contour(F, ok, G, lvl);
      lines += polys.length;
      if (!polys.length) continue;
      const d = polys.map((pl) => 'M' + pl.map(([x, y]) => `${(x * 1000 / G).toFixed(1)} ${(y * 1000 / G).toFixed(1)}`).join('L')).join('');
      const sw = (m === 0 ? 1.6 : 1) * P.line;
      groups.push(`<path d="${d}" stroke-width="${sw.toFixed(2)}"/>`);
    }
    const bg = P.transparent ? '' : `<rect width="1000" height="1000" fill="${P.bg}"/>\n`;
    return {
      info: `${lines} lines`,
      svg: `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="200mm" height="200mm">
${bg}<g fill="none" stroke="${P.fg}" stroke-linecap="round" stroke-linejoin="round">
<circle cx="500" cy="500" r="499" stroke-width="${P.line}"/>
${groups.join('\n')}
</g>
</svg>
`,
    };
  }
}

// marching squares, then join the little segments into long lines
function contour(F, ok, G, lvl) {
  const R = G + 1;
  const H = (i, j) => 2 * (j * R + i), V = (i, j) => 2 * (j * R + i) + 1;
  const segs = [];
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const a = j * R + i, b = a + 1, d = a + R, c = d + 1;
      if (!(ok[a] && ok[b] && ok[c] && ok[d])) continue;
      const cs = (F[a] > lvl ? 8 : 0) | (F[b] > lvl ? 4 : 0) | (F[c] > lvl ? 2 : 0) | (F[d] > lvl ? 1 : 0);
      if (cs === 0 || cs === 15) continue;
      const T = H(i, j), Rt = V(i + 1, j), B = H(i, j + 1), L = V(i, j);
      switch (cs) {
        case 1: case 14: segs.push([L, B]); break;
        case 2: case 13: segs.push([B, Rt]); break;
        case 3: case 12: segs.push([L, Rt]); break;
        case 4: case 11: segs.push([T, Rt]); break;
        case 6: case 9: segs.push([T, B]); break;
        case 7: case 8: segs.push([L, T]); break;
        case 5: segs.push([T, Rt], [L, B]); break;
        case 10: segs.push([L, T], [B, Rt]); break;
      }
    }
  }
  const pt = (e) => {
    const v = e & 1, k = e >> 1, i = k % R, j = (k - i) / R;
    const k2 = v ? k + R : k + 1;
    const t = (lvl - F[k]) / (F[k2] - F[k] || 1e-9);
    return v ? [i, j + t] : [i + t, j];
  };
  const at = new Map();
  segs.forEach(([e1, e2], s) => {
    for (const e of [e1, e2]) (at.get(e) || at.set(e, []).get(e)).push(s);
  });
  const used = new Uint8Array(segs.length);
  const polys = [];
  const walk = (e, line) => {
    for (;;) {
      const next = (at.get(e) || []).find((s) => !used[s]);
      if (next === undefined) return;
      used[next] = 1;
      const [a, b] = segs[next];
      e = a === e ? b : a;
      line.push(e);
    }
  };
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const fwd = [segs[s][0], segs[s][1]];
    walk(fwd[1], fwd);
    const back = [];
    walk(fwd[0], back);
    const all = back.reverse().concat(fwd);
    if (all.length > 2) polys.push(all.map(pt));
  }
  return polys;
}
