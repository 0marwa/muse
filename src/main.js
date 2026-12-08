import { AudioEngine } from './audio.js';
import { Sand, ModeMixer } from './sand.js';
import { renderTo, toSVG, toCanvas } from './render.js';
import { Liquid } from './liquid.js';

const $ = (s) => document.querySelector(s);

const P = {
  // sound
  gain: 6, modes: 3, morph: 0.12,
  // sand
  grains: 40000, size: 2.2, shake: 0.012, pull: 0.0012, body: 0.12, clean: 0, base: 18, family: 'auto',
  // liquid
  look: 'glossy', pattern: 'mandala', dish: 8, visc: 0.2, height: 1, shimmer: 0.6, drift: 0.03, levels: 6, line: 1.2,
  // shared
  fg: '#d9c7a3', bg: '#0e0d0c', transparent: false,
  autoCap: false, hold: 1.2, skipDup: true,
};

const PALETTES = {
  sand: ['#d9c7a3', '#0e0d0c'],
  ink: ['#1a1917', '#f1ece2'],
  salt: ['#f4f2ea', '#1c2a47'],
  rust: ['#c4562a', '#efe6d6'],
  mono: ['#ffffff', '#000000'],
};

const player = $('#player');
const audio = new AudioEngine(player);
const sand = new Sand(P.grains);
const mixer = new ModeMixer();
const liquid = new Liquid($('#gl'));
let frozen = false, drive = 0, songName = 'live';

// controls
function slider(parent, key, label, min, max, step, fmt = (v) => v) {
  const w = document.createElement('div');
  w.className = 'slider';
  w.innerHTML = `<label>${label}<span></span></label><input type="range" min="${min}" max="${max}" step="${step}" value="${P[key]}">`;
  const span = w.querySelector('span'), inp = w.querySelector('input');
  span.textContent = fmt(P[key]);
  inp.oninput = () => {
    P[key] = +inp.value;
    span.textContent = fmt(P[key]);
    if (key === 'grains') sand.resize(P.grains);
  };
  $(parent).append(w);
}
const pct = (v) => Math.round(v * 100) + '%';

slider('#soundCtl', 'gain', 'sensitivity', 1, 20, 0.5);
slider('#soundCtl', 'modes', 'notes blended', 1, 6, 1);
slider('#soundCtl', 'morph', 'morph speed', 0.01, 0.5, 0.01);

slider('#plateCtl', 'base', 'plate tension', 5, 60, 0.5, (v) => v + ' hz');
slider('#sandCtl', 'grains', 'grains', 5000, 150000, 1000, (v) => (v / 1000).toFixed(0) + 'k');
slider('#sandCtl', 'size', 'grain size', 0.6, 6, 0.1);
slider('#sandCtl', 'shake', 'shake', 0.002, 0.04, 0.001);
slider('#sandCtl', 'pull', 'settle pull', 0, 0.006, 0.0001);
slider('#sandCtl', 'body', 'line thickness', 0, 0.6, 0.01);
slider('#sandCtl', 'clean', 'clean strays', 0, 1, 0.01, pct);

slider('#liquidCtl', 'dish', 'dish size', 2, 20, 0.5, (v) => v + ' cm');
slider('#liquidCtl', 'visc', 'thickness', 0, 1, 0.01, pct);
slider('#liquidCtl', 'height', 'wave height', 0.1, 3, 0.05);
slider('#liquidCtl', 'shimmer', 'shimmer', 0, 3, 0.05, (v) => v + ' hz');
slider('#liquidCtl', 'drift', 'spin', 0, 0.3, 0.005);
slider('#liquidCtl', 'levels', 'ink lines', 2, 16, 1);
slider('#liquidCtl', 'line', 'line width', 0.3, 4, 0.1);

slider('#capCtl', 'hold', 'capture after', 0.3, 4, 0.1, (v) => v + ' s');

const pick = (id, key, after) => ($(id).onchange = (e) => { P[key] = e.target.value; after?.(); });
pick('#family', 'family', () => mixer.clear());
pick('#look', 'look');
pick('#pattern', 'pattern');
$('#scatter').onclick = () => sand.scatter();
$('#freeze').onclick = (e) => { frozen = !frozen; e.target.classList.toggle('on', frozen); };

for (const [name, [fg, bg]] of Object.entries(PALETTES)) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.title = name;
  b.style.background = `linear-gradient(135deg, ${bg} 50%, ${fg} 50%)`;
  b.onclick = () => { P.fg = $('#fg').value = fg; P.bg = $('#bg').value = bg; };
  $('#swatches').append(b);
}
$('#fg').oninput = (e) => (P.fg = e.target.value);
$('#bg').oninput = (e) => (P.bg = e.target.value);
for (const k of ['autoCap', 'skipDup', 'transparent']) {
  const el = $('#' + k);
  el.checked = P[k];
  el.onchange = () => (P[k] = el.checked);
}

// views
const sandView = {
  name: 'sand',
  el: $('#cv'),
  ctx: $('#cv').getContext('2d'),
  fit(css, dpr) {
    this.el.style.width = this.el.style.height = css + 'px';
    this.S = Math.min(2048, Math.round(css * dpr));
    this.el.width = this.el.height = this.S;
    this.img = this.ctx.createImageData(this.S, this.S);
    this.buf = new Uint32Array(this.img.data.buffer);
  },
  update(peaks) {
    mixer.update(peaks, P);
    if (!frozen) sand.step(mixer.active(P.modes), drive, P);
  },
  draw() { renderTo(this.buf, this.S, sand, P); this.ctx.putImageData(this.img, 0, 0); },
  key() { const d = mixer.dominant(); return d ? d.key.replace('+', 'p').replace(/-$/, 'm') : null; },
  label() { return mixer.active(P.modes).map((m) => m.key).join(' ') || 'no pattern'; },
  svg() { const { svg, kept } = toSVG(sand, P); return { svg, info: (kept / 1000).toFixed(1) + 'k grains' }; },
  raster(S, transparent) { return toCanvas(sand, P, S, transparent); },
};

const liquidView = {
  name: 'liquid',
  el: $('#gl'),
  fit: (css, dpr) => liquid.fit(css, dpr),
  update(peaks, dt) { liquid.update(peaks, drive, dt, P, frozen); },
  draw() { liquid.draw(P); },
  key: () => liquid.key(),
  label: () => liquid.label(P),
  svg: () => liquid.svg(P),
  raster: (S, transparent) => liquid.raster(P, S, transparent),
};

const views = { sand: sandView, liquid: liquidView };
let view = sandView;

function setView(name) {
  view = views[name];
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.view === name);
  for (const s of document.querySelectorAll('[data-view]:not(button)')) s.hidden = s.dataset.view !== name;
  for (const v of Object.values(views)) v.el.hidden = v !== view;
  curKey = null;
  fit();
}
for (const b of document.querySelectorAll('#tabs button')) b.onclick = () => setView(b.dataset.view);
if (liquid.broken) $('#tabs [data-view=liquid]').disabled = true;

// sources
const setSourceUI = () => {
  $('#mic').classList.toggle('on', audio.mode === 'mic');
  $('#tone').classList.toggle('on', audio.mode === 'tone');
};
async function loadFile(file) {
  if (!file || !file.type.startsWith('audio')) return;
  songName = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song';
  player.src = URL.createObjectURL(file);
  $('#songName').textContent = file.name;
  await audio.useFile();
  setSourceUI();
  player.play();
}
$('#file').onchange = (e) => loadFile(e.target.files[0]);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });
player.onplay = async () => { if (audio.mode !== 'file') { await audio.useFile(); setSourceUI(); } };

$('#mic').onclick = async () => {
  if (audio.mode === 'mic') audio.stop();
  else { try { songName = 'mic'; await audio.useMic(); } catch (e) { alert('mic blocked: ' + e.message); } }
  setSourceUI();
};
const toneHz = () => Math.round(40 * Math.pow(3000 / 40, $('#toneHz').value / 1000));
$('#toneVal').textContent = toneHz() + ' hz';
$('#tone').onclick = async () => {
  if (audio.mode === 'tone') audio.stop();
  else { songName = 'tone'; await audio.useTone(toneHz()); }
  setSourceUI();
};
$('#toneHz').oninput = () => { $('#toneVal').textContent = toneHz() + ' hz'; audio.setTone(toneHz()); };

// canvas size
function fit() {
  const st = $('#stage');
  const css = Math.floor(Math.min(st.clientWidth, st.clientHeight) - 48);
  view.fit(css, devicePixelRatio);
}
addEventListener('resize', fit);

// saving
let dir = null;
const caps = [];
const seen = new Set();
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}m${String(Math.floor(t % 60)).padStart(2, '0')}s`;
const t0 = performance.now();
const clock = () => (audio.mode === 'file' ? player.currentTime : (performance.now() - t0) / 1000);

function download(name, data, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function writeOut(name, data, type) {
  if (!dir) return download(name, data, type);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

function capture(auto = false) {
  const tag = view.key() || 'x';
  const name = `muse_${view.name}_${songName}_${mmss(clock())}_${tag.replace('#', 's')}.svg`;
  const { svg, info } = view.svg();
  const cap = { name, svg };
  caps.push(cap);

  const fig = document.createElement('figure');
  fig.innerHTML = `<img src="${view.raster(240).toDataURL()}"><figcaption>${mmss(clock())}  ${tag}<br>${info}</figcaption><button title="remove">×</button>`;
  fig.querySelector('img').onclick = () => download(name, svg, 'image/svg+xml');
  fig.querySelector('button').onclick = () => { caps.splice(caps.indexOf(cap), 1); fig.remove(); count(); };
  $('#gallery').prepend(fig);
  count();
  if (!auto || dir) writeOut(name, svg, 'image/svg+xml');
}
const count = () => ($('#capCount').textContent = caps.length ? `${caps.length} saved` : '');

$('#snapSvg').onclick = () => capture(false);
$('#snapPng').onclick = () => {
  const name = `muse_${view.name}_${songName}_${mmss(clock())}_4k.png`;
  view.raster(4096, P.transparent).toBlob((b) => writeOut(name, b, 'image/png'), 'image/png');
};
$('#pickDir').onclick = async () => {
  if (!window.showDirectoryPicker) return alert('folder saving only works in chrome, files will just download');
  dir = await window.showDirectoryPicker({ mode: 'readwrite' });
  $('#pickDir').textContent = 'folder: ' + dir.name;
};
$('#saveAll').onclick = async () => {
  for (const c of caps) {
    await writeOut(c.name, c.svg, 'image/svg+xml');
    if (!dir) await new Promise((r) => setTimeout(r, 250));
  }
};
$('#clearCaps').onclick = () => { caps.length = 0; seen.clear(); $('#gallery').innerHTML = ''; count(); };

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (e.code === 'Space' && audio.mode === 'file') { e.preventDefault(); player.paused ? player.play() : player.pause(); }
  if (e.key === 's') capture(false);
  if (e.key === 'f') $('#freeze').click();
  if (e.key === '1') setView('sand');
  if (e.key === '2' && !liquid.broken) setView('liquid');
});

// loop
let curKey = null, since = 0, captured = false, fps = 60, last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  let peaks = [], rms = 0;
  if (audio.mode) ({ peaks, rms } = audio.analyse(P.modes));
  drive += (Math.min(1.5, rms * P.gain) - drive) * 0.15;
  view.update(peaks, dt);
  view.draw();

  // auto save when the pattern changes and settles
  const key = view.key();
  if (key !== curKey) { curKey = key; since = now; captured = false; }
  if (P.autoCap && key && !captured && drive > 0.05 && now - since > P.hold * 1000) {
    captured = true;
    const id = view.name + key;
    if (!(P.skipDup && seen.has(id))) { seen.add(id); capture(true); }
  }

  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  const hz = peaks[0] ? Math.round(peaks[0].hz) + ' hz' : '-';
  $('#hud').textContent = `${audio.mode || 'idle'}  /  ${hz}  /  ${view.label()}  /  ${Math.round(fps)} fps`;
  requestAnimationFrame(frame);
}
setView('sand');
requestAnimationFrame(frame);
