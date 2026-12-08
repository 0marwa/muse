const hexRGB = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const abgr = ([r, g, b], a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;

// some grains fade into the bg, one is a bit lighter
const SHADE = [0.55, 0.7, 0.82, 0.92, 1, 1.12];
export function palette(P) {
  const fg = hexRGB(P.fg), bg = hexRGB(P.bg);
  const cols = SHADE.map((t) => (t <= 1 ? mix(bg, fg, t) : mix(fg, [255, 255, 255], t - 1)));
  return { hex: cols.map(toHex), u32: cols.map((c) => abgr(c)), bg: abgr(bg) };
}

// grains shaking more than this = strays, hidden
export const strayThresh = (clean) => 4 * (1 - clean) ** 3 + 0.004;

export function renderTo(buf, S, sand, P, transparent = false) {
  const pal = palette(P);
  buf.fill(transparent ? 0 : pal.bg);
  const { X, Y, R, SH, V, count } = sand;
  const th = strayThresh(P.clean);
  const k = (P.size * S) / 1000;
  for (let i = 0; i < count; i++) {
    if (V[i] > th) continue;
    const col = pal.u32[SH[i]];
    const d = k * R[i];
    const cx = X[i] * S, cy = Y[i] * S;
    if (d < 1.6) {
      const px = cx | 0, py = cy | 0;
      if (px >= 0 && px < S && py >= 0 && py < S) buf[py * S + px] = col;
      continue;
    }
    const r = d / 2, r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(S - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(S - 1, Math.ceil(cy + r));
    for (let py = y0; py <= y1; py++) {
      const dy = py + 0.5 - cy;
      for (let px = x0; px <= x1; px++) {
        const dx = px + 0.5 - cx;
        if (dx * dx + dy * dy <= r2) buf[py * S + px] = col;
      }
    }
  }
}

export function toSVG(sand, P) {
  const { X, Y, R, SH, V, count } = sand;
  const pal = palette(P);
  const th = strayThresh(P.clean);
  const groups = pal.hex.map(() => []);
  let kept = 0;
  for (let i = 0; i < count; i++) {
    if (V[i] > th) continue;
    kept++;
    groups[SH[i]].push(
      `<circle cx="${(X[i] * 1000).toFixed(1)}" cy="${(Y[i] * 1000).toFixed(1)}" r="${((P.size * R[i]) / 2).toFixed(2)}"/>`
    );
  }
  const bg = P.transparent ? '' : `<rect width="1000" height="1000" fill="${P.bg}"/>\n`;
  const body = groups.map((g, k) => (g.length ? `<g fill="${pal.hex[k]}">${g.join('')}</g>` : '')).join('\n');
  return {
    kept,
    svg: `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="200mm" height="200mm">
${bg}${body}
</svg>
`,
  };
}

export function toCanvas(sand, P, S, transparent = false) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(S, S);
  renderTo(new Uint32Array(img.data.buffer), S, sand, P, transparent);
  ctx.putImageData(img, 0, 0);
  return cv;
}
