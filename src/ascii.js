// ascii: the plate cut into a grid of letters. more sand (or more wave) in a cell = a denser letter

import { strayThresh } from './render.js';
import { fieldAt } from './liquid.js';

export const RAMPS = {
  classic: ' .:-=+*#%@',
  blocks: ' ░▒▓█',
  dots: ' ·•●',
  lines: ' -=≡',
  binary: ' 01',
  stars: ' .+*✱',
};

const CHAR = 0.6; // a mono letter is about 0.6 as wide as it is tall
export const rowsFor = (cols) => Math.max(1, Math.round(cols * CHAR));

export const rampOf = (P) => {
  const r = P.ramp === 'custom' ? P.chars : RAMPS[P.ramp] || RAMPS.classic;
  return [...(r.length > 1 ? r : RAMPS.classic)]; // spread so emoji + ░ count as one letter
};

// how full each cell is, 0..1
function sandCells(sand, P, cols, rows) {
  const { X, Y, V, count } = sand;
  const th = strayThresh(P.clean);
  const c = new Float32Array(cols * rows);
  for (let i = 0; i < count; i++) {
    if (V[i] > th) continue;
    const x = Math.min(cols - 1, (X[i] * cols) | 0), y = Math.min(rows - 1, (Y[i] * rows) | 0);
    c[y * cols + x]++;
  }
  // the fullest few cells set the top, so one crowded corner doesnt wash out the rest
  const full = [...c].filter((v) => v > 0).sort((a, b) => a - b);
  const top = full[Math.floor(full.length * 0.97)] || 1;
  for (let i = 0; i < c.length; i++) c[i] = Math.min(1, c[i] / top);
  return c;
}

// ripples are often way smaller than a letter. so zoom into the middle of the dish
// until each ripple gets a few letters, then crests = letters, troughs = empty
const PER_RIPPLE = 4;
function liquidCells(waves, cols, rows) {
  const kmax = Math.max(1, ...waves.map((w) => w.k));
  const zoom = Math.min(1, (Math.min(cols, rows) * Math.PI) / (PER_RIPPLE * kmax));
  const c = new Float32Array(cols * rows);
  let top = 1e-6;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = (((i + 0.5) / cols) * 2 - 1) * zoom, y = (((j + 0.5) / rows) * 2 - 1) * zoom;
      const v = Math.hypot(x, y) < 0.97 ? Math.max(0, fieldAt(waves, x, y)) : 0;
      c[j * cols + i] = v;
      top = Math.max(top, v);
    }
  }
  for (let i = 0; i < c.length; i++) c[i] /= top;
  return c;
}

// src = {sand} or {waves}. returns the letters as lines of text
export function asciiLines(src, P) {
  const cols = P.cols, rows = rowsFor(cols);
  const cells = src.sand ? sandCells(src.sand, P, cols, rows) : liquidCells(src.waves, cols, rows);
  const ramp = rampOf(P), n = ramp.length - 1;
  const lines = [];
  for (let j = 0; j < rows; j++) {
    let s = '';
    for (let i = 0; i < cols; i++) {
      const v = cells[j * cols + i] ** (1 / P.density);
      s += ramp[Math.min(n, Math.round(v * n))];
    }
    lines.push(s);
  }
  return lines;
}

const FONT = 'ui-monospace, menlo, monospace';

export function asciiDraw(ctx, lines, P, S, transparent = false) {
  const cols = [...lines[0]].length, rows = lines.length;
  const cw = S / cols, fs = cw / CHAR, top = (S - rows * fs) / 2;
  ctx.clearRect(0, 0, S, S);
  if (!transparent) { ctx.fillStyle = P.bg; ctx.fillRect(0, 0, S, S); }
  ctx.fillStyle = P.fg;
  ctx.font = `${fs}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, j) => {
    [...line].forEach((ch, i) => { if (ch !== ' ') ctx.fillText(ch, (i + 0.5) * cw, top + (j + 0.5) * fs); });
  });
}

export function asciiCanvas(lines, P, S, transparent = false) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  asciiDraw(cv.getContext('2d'), lines, P, S, transparent);
  return cv;
}

// real text in the svg, so the font can be swapped in inkscape
export function asciiSVG(lines, P) {
  const cols = [...lines[0]].length, rows = lines.length;
  const fs = 1000 / cols / CHAR, top = (1000 - rows * fs) / 2;
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const bg = P.transparent ? '' : `<rect width="1000" height="1000" fill="${P.bg}"/>\n`;
  const body = lines
    .map((l, j) => `<text y="${(top + (j + 0.5) * fs).toFixed(2)}" textLength="1000" lengthAdjust="spacing">${esc(l)}</text>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="200mm" height="200mm">
${bg}<g fill="${P.fg}" font-family="${FONT}" font-size="${fs.toFixed(2)}" dominant-baseline="central" xml:space="preserve">
${body}
</g>
</svg>
`;
}

export const asciiText = (lines) => lines.join('\n') + '\n';
